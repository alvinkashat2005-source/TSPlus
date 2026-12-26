// Pass enroll (src/content/features/pass.js) on made-up TSS pages (mock-pass.html):
// save classes on their enrollment pages, learn the pass times, then enroll from the
// home page through a hidden frame. Run after `npm run build`: node tests/e2e/pass.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { agree } from './common.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const here = path.dirname(fileURLToPath(import.meta.url));
const extPath = path.resolve(here, '../..');
const mock = fs.readFileSync(path.join(here, 'mock-pass.html'), 'utf8');
const shots = process.argv[2];

const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'tssp-pass-')), {
  channel: 'chromium',
  headless: true,
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  args: [`--disable-extensions-except=${extPath}`, `--load-extension=${extPath}`]
});
await agree(ctx);
await ctx.route('https://www.ratemyprofessors.com/**', (route) => route.abort());
await ctx.route('https://tss.ucsd.edu/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: mock }));

let failures = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
  if (!ok) failures++;
};
let [sw] = ctx.serviceWorkers();
if (!sw) sw = await ctx.waitForEvent('serviceworker');
/** What is in storage; the page shows a change first and stores it a moment later. */
const stored = async (key) => { await page.waitForTimeout(250); return sw.evaluate(async (k) => (await chrome.storage.local.get(k))[k], key); };
const setSettings = (patch) => sw.evaluate(async (p) => {
  const cur = (await chrome.storage.sync.get('settings')).settings || {};
  await chrome.storage.sync.set({ settings: Object.assign(cur, p) });
}, patch);

const page = await ctx.newPage();
page.on('pageerror', (e) => { console.log('pageerror', e.message); failures++; });
const pkg = (n) => `#ZUSModule-display?TileType=MYMOD&/Detail/EventPackage/SM/${n}/00000000/0/0/2026/3/?`;
const go = async (hash) => {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await page.waitForTimeout(300);
};
await page.goto('https://tss.ucsd.edu/fiori#Shell-home');
await page.waitForFunction(() => document.getElementById('ovp'));
check('home: no card while nothing is saved', (await page.locator('.tssp-pass-card').count()) === 0);

// Saving classes on their enrollment pages.
await go(pkg(125));
await page.waitForSelector('.tssp-pass-savebtn', { timeout: 8000 }).catch(() => {});
const note = await page.locator('.tssp-pass-save').textContent().catch(() => '');
check('enrollment page: "Add to pass", with a note that pass times are not known yet', /Add to pass/.test(note) && /One tap to enroll/.test(note), note);
await page.locator('.tssp-pass-savebtn').tap();
await page.waitForSelector('.tssp-pass-saved', { timeout: 3000 }).catch(() => {});
const savedNote = await page.locator('.tssp-pass-save').textContent().catch(() => '');
check('saving says so', /Added to pass/.test(savedNote) && /on your home page/.test(savedNote) && !/Appointment Times/.test(savedNote), savedNote);
const first = ((await stored('passClasses')) || [])[0] || {};
check('the saved class has its course, grading option, term and address (without TSS\'s app state)',
  first.code === 'ABC-125' && first.title === 'Example Studies 125' && first.grading === 'Letter Grade' && first.term === '2026/2027 winter' &&
  first.hash === pkg(125).slice(1) && first.key === '/Detail/EventPackage/SM/125/00000000/0/0/2026/3', JSON.stringify(first));
if (shots) await page.screenshot({ path: path.join(shots, 'pass-save.png') });
for (const n of [130, 140, 150]) {
  await go(pkg(n));
  await page.waitForFunction((x) => document.querySelector('.tssp-pass-savebtn') && /Example Studies/.test(document.querySelector('.sapUxAPObjectPageHeaderTitleText')?.textContent || '') && document.querySelector('.sapUxAPObjectPageHeaderTitleText').textContent.endsWith(String(x)), n, { timeout: 8000 }).catch(() => {});
  await page.locator('.tssp-pass-savebtn').tap();
  await page.waitForSelector('.tssp-pass-saved', { timeout: 3000 }).catch(() => {});
}
check('four classes saved', ((await stored('passClasses')) || []).length === 4, JSON.stringify(((await stored('passClasses')) || []).map((c) => c.code)));
await page.locator('.tssp-pass-save .tssp-pass-link').tap(); // Remove (ABC-150)
await page.waitForSelector('.tssp-pass-savebtn', { timeout: 3000 }).catch(() => {});
check('"Remove" on the page takes the class off the list', ((await stored('passClasses')) || []).length === 3);

// Pass times, read out of sight from My Appointment Times (never opened in this tab).
await page.waitForFunction(() => true);
let bgPasses = [];
for (let i = 0; i < 40 && bgPasses.length < 2; i++) { await page.waitForTimeout(500); bgPasses = (await stored('passTimes')) || []; }
check('pass times are read out of sight, without opening My Appointment Times', bgPasses.length === 2 && bgPasses[1].name === 'Second Pass' && (await stored('passTimesAt'))?.ok === true &&
  !(await page.evaluate(() => location.hash)).includes('apptTimes'), JSON.stringify(bgPasses));
await page.waitForTimeout(800);
check('...and the hidden page is gone after', (await page.locator('iframe.tssp-pass-frame').count()) === 0);
// Opening My Appointment Times still updates them.
await sw.evaluate(() => chrome.storage.local.remove('passTimes'));
await go('#YStudent-apptTimes');
await page.waitForFunction(() => true);
await page.waitForTimeout(800);
const passes = (await stored('passTimes')) || [];
check('My Appointment Times: both passes noted, in Pacific time', passes.length === 2 && passes[1].name === 'Second Pass' && passes[1].term === '2026/2027 winter' &&
  new Date(passes[1].opens).toISOString() === '2020-11-17T21:50:00.000Z', JSON.stringify(passes));

// The home card.
await go('#Shell-home');
await page.waitForSelector('.tssp-pass-card', { timeout: 5000 }).catch(() => {});
const card = await page.evaluate(() => {
  const c = document.querySelector('.tssp-pass-card');
  const first = document.querySelector('.easyScanLayoutItemWrapper');
  return c && { text: c.textContent, rows: c.querySelectorAll('.tssp-pass-row').length, above: c.getBoundingClientRect().bottom <= first.getBoundingClientRect().top + 1,
    btn: c.querySelector('.tssp-pass-go').getBoundingClientRect().height };
});
check('home: "Your pass is open" card above the other cards, one row per class', card && /Your pass is open/.test(card.text) && /Second Pass, closes/.test(card.text) && card.rows === 3 && card.above, JSON.stringify(card));
check('home: the Enroll buttons are big enough to tap', card && card.btn >= 40, String(card && card.btn));
check('home: pass times are given in Pacific time, as TSS does', card && /closes \w{3}, \w{3} \d+, \d+:\d\d\s[AP]M PT/.test(card.text), card && card.text.slice(0, 80));
const look = await page.evaluate(() => {
  const c = document.querySelector('.tssp-pass-card');
  c.parentElement.style.textAlign = 'center'; // TSS centers and keeps on one line what is around the card
  c.parentElement.style.whiteSpace = 'nowrap';
  const name = c.querySelector('.tssp-pass-name');
  name.textContent = 'A Very Long Example Course Title That Takes More Than One Line On A Phone';
  const go = c.querySelector('.tssp-pass-go').getBoundingClientRect();
  const r = name.getBoundingClientRect();
  return { align: getComputedStyle(name).textAlign, wraps: r.height > 20, clear: r.right <= go.left + 1 };
});
check('home: the card\'s text is left-aligned and wraps clear of the button, whatever TSS sets around it', look.align === 'left' && look.wraps && look.clear, JSON.stringify(look));
if (shots) await page.screenshot({ path: path.join(shots, 'pass-home.png') });

const row = (code) => page.locator('.tssp-pass-row', { hasText: code });
const waitState = (code, re, ms = 20000) => page.waitForFunction(([c, r]) => {
  const el = [...document.querySelectorAll('.tssp-pass-row')].find((x) => x.textContent.includes(c));
  return el && new RegExp(r).test(el.getAttribute('data-state'));
}, [code, re], { timeout: ms }).catch(() => {});

await row('ABC-125').locator('.tssp-pass-go').tap();
await page.waitForTimeout(200);
const during = await page.evaluate(() => ({ frame: Boolean(document.querySelector('iframe.tssp-pass-frame')), state: document.querySelector('.tssp-pass-row').getAttribute('data-state'), label: document.querySelector('.tssp-pass-go').textContent }));
check('tapping Enroll works out of sight, in a hidden frame', during.frame && /queued|loading|pressed/.test(during.state), JSON.stringify(during));
await waitState('ABC-125', '^enrolled$');
const after = await page.evaluate(() => {
  const r = [...document.querySelectorAll('.tssp-pass-row')].find((x) => x.textContent.includes('ABC-125'));
  return { state: r.getAttribute('data-state'), text: r.textContent, hash: location.hash, pressedHere: window.__pressed };
});
check('ABC-125: grading option picked in TSS\'s picker, then enrolled, with TSS\'s own answer, and the home page never left', after.state === 'enrolled' && /Your (booking|enrollment) was successful\./.test(after.text) && /Enrolled/.test(after.text) && after.hash === '#Shell-home' && after.pressedHere === 0, JSON.stringify(after));
await page.waitForTimeout(1800);
check('the hidden frame is gone once TSS has answered', (await page.locator('iframe.tssp-pass-frame').count()) === 0);
check('enrolled is remembered', ((await stored('passClasses')) || []).find((c) => c.code === 'ABC-125')?.state === 'enrolled');

await row('ABC-130').locator('.tssp-pass-go').tap();
await waitState('ABC-130', '^fail$');
const full = await row('ABC-130').textContent();
check('ABC-130: TSS\'s error shown, with "Try again" and "Open and enroll"', /Class is full\./.test(full) && /Try again/.test(full) && /Open and enroll/.test(full), full);

await row('ABC-140').locator('.tssp-pass-go').tap();
await waitState('ABC-140', '^ask$');
const ask = await row('ABC-140').textContent();
check('ABC-140: a question from TSS is not answered for you; the button opens the page', /join the waitlist/.test(ask) && (await row('ABC-140').locator('.tssp-pass-go').textContent()) === 'Open', ask);
if (shots) await page.screenshot({ path: path.join(shots, 'pass-results.png') });

// "Open and enroll": the page opens in this tab and TS+ presses Enroll / Save once it loads,
// after picking the saved grading option (here not the one the page shows first).
await sw.evaluate(async () => {
  const { passClasses } = await chrome.storage.local.get('passClasses');
  await chrome.storage.local.set({ passClasses: passClasses.map((c) => (c.code === 'ABC-130' ? { ...c, grading: 'Pass/No Pass' } : c)) });
});
await page.waitForTimeout(300);
await row('ABC-130').locator('.tssp-pass-link', { hasText: 'Open and enroll' }).tap();
await page.waitForFunction(() => window.__pressed === 1, null, { timeout: 10000 }).catch(() => {});
await page.waitForFunction(() => /Class is full/.test(document.getElementById('tssplus-root')?.shadowRoot.querySelector('.toasts')?.textContent || ''), null, { timeout: 5000 }).catch(() => {});
const opened = await page.evaluate(() => ({ hash: location.hash, pressed: window.__pressed, selected: window.__selected,
  grade: document.querySelector('#fields .sapMHBox .sapMObjStatusText')?.textContent, picker: Boolean(document.getElementById('gradingScaleSelectList')), toast: document.getElementById('tssplus-root')?.shadowRoot.querySelector('.toasts')?.textContent || '' }));
check('"Open and enroll" opens the page, picks the saved grading option, closes the picker, presses Enroll / Save once and shows TSS\'s answer',
  /EventPackage\/SM\/130\//.test(opened.hash) && opened.pressed === 1 && opened.selected === 1 && opened.grade === 'Pass/No Pass' && !opened.picker && /ABC-130: Class is full\./.test(opened.toast), JSON.stringify(opened));
await page.reload();
await page.waitForTimeout(2500);
check('...only once: coming back to the page later does not press it again', (await page.evaluate(() => window.__pressed)) === 0);

await go('#Shell-home');
await page.waitForSelector('.tssp-pass-card', { timeout: 5000 }).catch(() => {});
await row('ABC-140').locator('.tssp-pass-link', { hasText: 'Remove' }).tap();
await page.waitForTimeout(400);
const left = await page.evaluate(() => [...document.querySelectorAll('.tssp-pass-row')].map((r) => `${r.querySelector('.tssp-pass-code').firstChild.textContent}:${r.getAttribute('data-state')}`));
check('"Remove" on the home card; an enrolled class stays marked enrolled after a reload', left.join() === 'ABC-125:enrolled,ABC-130:ready', JSON.stringify(left));

await setSettings({ passEnroll: false });
await page.waitForTimeout(500);
check('turning the setting off removes the card', (await page.locator('.tssp-pass-card').count()) === 0);
await setSettings({ passEnroll: true });
await page.waitForSelector('.tssp-pass-card', { timeout: 3000 }).catch(() => {});
check('and back on brings it back', (await page.locator('.tssp-pass-card').count()) === 1);

// No pass open for the term: no card.
await sw.evaluate(async () => {
  const { passTimes } = await chrome.storage.local.get('passTimes');
  await chrome.storage.local.set({ passTimes: passTimes.map((p) => ({ ...p, opens: Date.now() + 864e5, closes: Date.now() + 2 * 864e5 })) });
});
await page.waitForTimeout(800);
check('before the pass opens, the home page has no card', (await page.locator('.tssp-pass-card').count()) === 0);
await go(pkg(130));
await page.waitForSelector('.tssp-pass-save', { timeout: 8000 }).catch(() => {});
const upcoming = await page.locator('.tssp-pass-save').textContent().catch(() => '');
check('...and the enrollment page says when it will show up', /Added to pass/.test(upcoming) && /when your pass opens, /.test(upcoming), upcoming);

// A class you are already in is not offered for saving; one saved before you enrolled elsewhere is only looked at.
await sw.evaluate(async () => {
  const { passTimes, passClasses } = await chrome.storage.local.get(['passTimes', 'passClasses']);
  const like = passClasses.find((c) => c.code === 'ABC-130');
  await chrome.storage.local.set({ passTimes: passTimes.map((p) => ({ ...p, opens: 1, closes: Date.now() + 864e5 })),
    passClasses: [...passClasses, { ...like, key: like.key.replace('130', '126'), hash: like.hash.replace('130', '126'), code: 'ABC-126', title: 'Example Studies 126' }] });
});
await go('#Shell-home');
await page.waitForSelector('.tssp-pass-card', { timeout: 5000 }).catch(() => {});
await row('ABC-126').locator('.tssp-pass-go').tap();
await waitState('ABC-126', '^(done|enrolled|fail|ask)$');
const checked = await row('ABC-126').textContent();
check('a class you are already in: Enroll only reads the hidden page, "Already enrolled."', /Already enrolled\./.test(checked) && (await row('ABC-126').getAttribute('data-state')) === 'done', checked);
await go(pkg(126));
await page.waitForFunction(() => /Enrolled/.test(document.getElementById('fields')?.textContent || ''), null, { timeout: 5000 }).catch(() => {});
await page.waitForTimeout(500);
check('...and its page offers no "Add to pass"', (await page.locator('.tssp-pass-save').count()) === 0);

// TSS's star is its wishlist and "Add to pass" is TS+'s list: two separate things. Starring asks about the pass, once.
const listed = async () => ((await stored('passClasses')) || []).map((c) => c.code);
const wished = () => page.evaluate(() => JSON.parse(localStorage.getItem('mockWish') || '[]'));
const question = page.locator('.toast[data-id="pass-ask"]');
const asked = async (yes) => { await question.waitFor({ state: yes ? 'visible' : 'detached', timeout: 4000 }).catch(() => {}); return (await question.count()) === (yes ? 1 : 0); };
const onPage = async (n, words) => { await page.waitForFunction(([x, w]) => (document.querySelector('.sapUxAPObjectPageHeaderTitleText')?.textContent || '').endsWith(String(x)) && new RegExp(w).test(document.querySelector('.tssp-pass-save')?.textContent || ''), [n, words], { timeout: 8000 }).catch(() => {}); return page.locator('.tssp-pass-save').textContent().catch(() => ''); };
await go(pkg(160));
await page.waitForSelector('#star-btn', { timeout: 8000 }).catch(() => {});
check('a page with TSS\'s star has the "Add to pass" button too', /^Add to pass/.test(await onPage(160, 'Add to pass')) && (await page.locator('.tssp-pass-savebtn').count()) === 1);
await page.locator('#star-btn').tap();
const askedIt = await asked(true);
const words = askedIt ? await question.textContent() : '';
check('starring asks whether to add it to your pass, and adds nothing by itself', askedIt && /ABC-160 is on your wishlist\. Add it to your pass too\?/.test(words) && !(await listed()).includes('ABC-160'), `${words} ${JSON.stringify(await listed())}`);
if (shots) await page.screenshot({ path: path.join(shots, 'pass-star.png') });
await question.locator('.btn', { hasText: 'Not now' }).tap();
await page.waitForTimeout(800);
check('..."Not now" leaves it wishlisted, off your pass, with the button still there', (await asked(false)) && !(await listed()).includes('ABC-160') && (await wished()).includes(160) && (await page.locator('.tssp-pass-savebtn').count()) === 1, JSON.stringify(await listed()));
await page.locator('#star-btn').tap(); // off
await page.waitForTimeout(900);
check('unstarring asks nothing', (await question.count()) === 0 && !(await wished()).includes(160));
await page.locator('#star-btn').tap(); // on again
await asked(true);
await question.locator('.btn', { hasText: 'Add to pass' }).tap();
check('..."Add to pass" in the question adds it', /Added to pass/.test(await onPage(160, 'Added to pass')) && (await listed()).includes('ABC-160'), JSON.stringify(await listed()));
await page.locator('#star-btn').tap(); // off
await page.waitForTimeout(900);
check('unstarring a class leaves it on your pass', !(await wished()).includes(160) && (await listed()).includes('ABC-160') && /Added to pass/.test(await onPage(160, 'Added')), JSON.stringify(await listed()));
await page.locator('#star-btn').tap(); // on
await page.waitForTimeout(900);
check('starring a class already on your pass asks nothing', (await wished()).includes(160) && (await question.count()) === 0);
await page.locator('.tssp-pass-save .tssp-pass-link').tap();
await onPage(160, 'Add to pass');
await page.waitForTimeout(500);
check('"Remove" takes it off your pass and leaves the star, and asks nothing', !(await listed()).includes('ABC-160') && (await wished()).includes(160) && (await question.count()) === 0, JSON.stringify(await listed()));
await page.locator('.tssp-pass-savebtn').tap();
await onPage(160, 'Added to pass');
await page.evaluate(() => { const w = JSON.parse(localStorage.getItem('mockWish') || '[]'); w.push(170); localStorage.setItem('mockWish', JSON.stringify(w)); }); // starred before, here or elsewhere in TSS
await go(pkg(170));
const earlier = await onPage(170, 'Add to pass');
await page.waitForTimeout(800);
check('opening a class starred earlier neither adds it nor asks; the button is there', /^Add to pass/.test(earlier) && !(await listed()).includes('ABC-170') && (await question.count()) === 0, `${earlier} ${JSON.stringify(await listed())}`);
// TSS filling in the star by itself, with nobody pressing anything.
await go(pkg(162));
await onPage(162, 'Add to pass');
await page.evaluate(() => { localStorage.setItem('mockWish', JSON.stringify([...JSON.parse(localStorage.getItem('mockWish') || '[]'), 162])); document.querySelector('#star-btn .sapUiIcon').setAttribute('data-icon', 'favorite'); document.body.append(document.createElement('i')); });
await page.waitForTimeout(900);
check('a star TSS fills in by itself asks nothing', (await question.count()) === 0);
await go(pkg(163));
await onPage(163, 'Add to pass');
await page.locator('#star-btn').tap();
const beforeLeaving = await asked(true);
await go('#Shell-home');
check('the question goes when you leave the page', beforeLeaving && (await asked(false)));
await page.waitForSelector('.tssp-pass-card', { timeout: 5000 }).catch(() => {});
const onCard = await page.locator('.tssp-pass-card').textContent();
check('the home card lists what you added to your pass, not what is only wishlisted', /ABC-160/.test(onCard) && !/ABC-16[23]|ABC-170/.test(onCard), onCard);
await row('ABC-160').locator('.tssp-pass-link', { hasText: 'Remove' }).tap();
await page.waitForTimeout(400);
await go(pkg(160));
check('a class removed from the home card does not come back by itself while still starred', /^Add to pass/.test(await onPage(160, 'Add to pass')) && !(await listed()).includes('ABC-160') && (await wished()).includes(160), JSON.stringify(await listed()));

// A class that needs department approval: no Enroll / Save on its page, only the star and TSS's red note.
await go(pkg(180));
await page.waitForSelector('#star-btn', { timeout: 8000 }).catch(() => {});
check('approval needed: the page without Enroll / Save still offers "Add to pass"', /^Add to pass/.test(await onPage(180, 'Add to pass')));
await page.locator('.tssp-pass-savebtn').tap();
const apprNote = await onPage(180, 'Added to pass');
const appr = ((await stored('passClasses')) || []).find((c) => c.code === 'ABC-180') || {};
check('...adding it lists it, noting what TSS says', appr.blocked === 'This section requires department approval to enroll.' && /does not offer Enroll \/ Save here yet/.test(apprNote), JSON.stringify(appr));
await go('#Shell-home');
await page.waitForSelector('.tssp-pass-card', { timeout: 5000 }).catch(() => {});
check('...the home card says so before you tap', /Last checked: This section requires department approval to enroll\./.test(await row('ABC-180').textContent()));
const t0 = Date.now();
await row('ABC-180').locator('.tssp-pass-go').tap();
await waitState('ABC-180', '^(blocked|fail|noload|unknown)$', 20000);
const blockedRow = await row('ABC-180').textContent();
check('...and Enroll comes back quickly with TSS\'s note, nothing pressed', (await row('ABC-180').getAttribute('data-state')) === 'blocked' && /requires department approval/.test(blockedRow) && Date.now() - t0 < 9000, `${Date.now() - t0}ms ${blockedRow}`);

await ctx.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
