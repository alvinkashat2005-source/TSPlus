// Enrolling from the home page when TSS does something unexpected (src/content/features/pass.js):
// refusals and unclear answers, leaving for another class, slow or greyed out pages, an old page
// left in the document, two tabs. All on made-up pages (mock-pass.html); the test says how TSS
// treats each class. Run after `npm run build`: node tests/e2e/enroll-safety.mjs
import fs from 'node:fs';
import path from 'node:path';
import { launch, quicker, here, check, done } from './common.mjs';

const mock = fs.readFileSync(path.join(here, 'mock-pass.html'), 'utf8');
const pkg = (n) => `#ZUSModule-display?TileType=MYMOD&/Detail/EventPackage/SM/${n}/00000000/0/0/2026/3/?`;
const keyOf = (n) => `/Detail/EventPackage/SM/${n}/00000000/0/0/2026/3`;
const item = (n) => ({ key: keyOf(n), hash: pkg(n).slice(1), code: `ABC-${n}`, title: `Example Studies ${n}`, grading: 'Letter Grade',
  blocked: '', termLabel: '2026/2027 - Winter Quarter', term: '2026/2027 winter', savedAt: 1 });
const FAST = { loadMs: 100, answerMs: 100 };

const PASS = 'src/content/features/pass.js';

/** A browser with these classes saved and a pass open, on the home page. */
async function world({ ext, classes = [], say = {} } = {}) {
  const { ctx, sw, setSettings } = await launch({ ext });
  await ctx.route('https://tss.ucsd.edu/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: mock }));
  await sw.evaluate((saved) => chrome.storage.local.set({ passClasses: saved, passTimesAt: { at: Date.now(), ok: true },
    passTimes: [{ term: '2026/2027 winter', name: 'Second Pass', opens: 1, closes: 4070908799000 }] }), classes.map(item));
  const tab = async () => {
    const page = await ctx.newPage();
    page.on('pageerror', (e) => check('no error on the page', false, e.message));
    await page.goto('https://tss.ucsd.edu/fiori#Shell-home');
    return page;
  };
  const page = await tab();
  const setSay = (more) => page.evaluate((s) => localStorage.setItem('mockSay', JSON.stringify({ ...JSON.parse(localStorage.getItem('mockSay') || '{}'), ...s })), more);
  await setSay(say);
  const w = {
    ctx, sw, page, tab, setSay, setSettings,
    pressed: () => page.evaluate(() => JSON.parse(localStorage.getItem('mockPressed') || '[]')),
    forget: () => page.evaluate(() => localStorage.removeItem('mockPressed')),
    saved: (n) => sw.evaluate(async (k) => (await chrome.storage.local.get('passClasses')).passClasses.find((c) => c.key === k), keyOf(n)),
    /** The state saved for a class. The row shows it first and it is saved a moment later, so this waits up to 3 s for `want`. */
    savedAs: async (n, want) => {
      let state;
      for (let i = 0; i < 30 && (state = (await w.saved(n)).state) !== want; i++) await page.waitForTimeout(100);
      return state === want;
    },
    go: async (hash, ms = 0) => { await page.evaluate((h) => { location.hash = h; }, hash); await page.waitForTimeout(ms); },
    row: (n, on = page) => on.locator('.tssp-pass-row', { hasText: `ABC-${n}` }),
    /** Waits until the class's row says something final; gives { state, text, button }. */
    outcome: async (n, ms = 25000, on = page) => {
      await on.waitForFunction((code) => {
        const el = [...document.querySelectorAll('.tssp-pass-row')].find((x) => x.textContent.includes(code));
        return el && !/^(ready|queued|loading|grading|pressed)$/.test(el.getAttribute('data-state'));
      }, `ABC-${n}`, { timeout: ms }).catch(() => {});
      return on.evaluate((code) => {
        const el = [...document.querySelectorAll('.tssp-pass-row')].find((x) => x.textContent.includes(code));
        return el ? { state: el.getAttribute('data-state'), text: el.querySelector('.tssp-pass-said')?.textContent || '', button: el.querySelector('.tssp-pass-go').textContent } : { state: '(no row)', text: '', button: '' };
      }, `ABC-${n}`);
    },
    toasts: () => page.evaluate(() => document.getElementById('tssplus-root')?.shadowRoot.querySelector('.toasts')?.textContent || ''),
    /** Gets "Open and enroll" for a class (a first try that TSS refuses), then has TSS treat it as `then` and clicks it. */
    openAndEnroll: async (n, then) => {
      await setSay({ [n]: { ...FAST, toast: 'Class is full.', status: '' } });
      await w.row(n).locator('.tssp-pass-go').click();
      await w.outcome(n);
      await w.forget();
      await setSay({ [n]: then });
      await w.row(n).locator('.tssp-pass-link', { hasText: 'Open and enroll' }).click();
    }
  };
  await page.waitForSelector('.tssp-pass-card', { timeout: 8000 }).catch(() => {});
  return w;
}

const groups = {
  // ---------- What TSS says ----------
  async refusals() {
    const w = await world({ classes: [201, 202, 203, 208], say: {
      201: { ...FAST, toast: 'Your booking was unsuccessful.', status: '' },
      202: { ...FAST, toast: 'You cannot be enrolled in this class.', status: '' },
      203: { ...FAST, toast: 'The waitlist is full.', status: '' },
      208: { ...FAST, box: 'Your booking was unsuccessful.', status: '' }
    } });
    const unsuccessful = /Your (booking|enrollment) was unsuccessful\./; // TS+ says "enrollment" on TSS's pages
    for (const [n, words] of [[201, unsuccessful], [202, /You cannot be enrolled in this class\./], [203, /The waitlist is full\./], [208, unsuccessful]]) {
      await w.row(n).locator('.tssp-pass-go').click();
      const r = await w.outcome(n);
      check(`${words.source.replace(/\\/g, '')}${n === 208 ? ' (in a message box)' : ''} is not enrolled`, r.state === 'fail' && words.test(r.text) && r.button === 'Try again' && !(await w.saved(n)).state, JSON.stringify({ ...r, saved: (await w.saved(n)).state }));
    }
    await w.ctx.close();
  },

  async unclear() {
    const w = await world({ classes: [204, 207], say: {
      204: { ...FAST, toast: 'Your request was received.', status: '' },
      207: { ...FAST, toast: 'Your request was received.', status: 'Enrolled' }
    } });
    await w.row(204).locator('.tssp-pass-go').click();
    const r = await w.outcome(204);
    check('an unclear answer is unknown, with TSS\'s words and "Check My Courses"; the button opens the page', r.state === 'unknown' && /Your request was received\./.test(r.text) && /Check My Courses/.test(r.text) && r.button === 'Open' && !(await w.saved(204)).state, JSON.stringify(r));
    await w.row(207).locator('.tssp-pass-go').click();
    const ok = await w.outcome(207);
    check('...unless the page\'s Status field says Enrolled', ok.state === 'enrolled' && (await w.savedAs(207, 'enrolled')), JSON.stringify(ok));
    await w.ctx.close();
  },

  async waitlist() {
    const w = await world({ classes: [205, 206, 216], say: {
      205: { ...FAST, toast: 'You have been added to the waitlist.', status: '' },
      206: { ...FAST, toast: 'Your booking was successful.', status: 'Waitlisted' },
      216: { ...FAST, already: 'Waitlisted' }
    } });
    await w.row(205).locator('.tssp-pass-go').click();
    const a = await w.outcome(205);
    check('added to the waitlist: "Waitlisted"', a.state === 'waitlisted' && a.button === 'Waitlisted', JSON.stringify(a));
    await w.row(206).locator('.tssp-pass-go').click();
    const b = await w.outcome(206);
    check('a successful booking with Status "Waitlisted" is waitlisted, not enrolled', b.state === 'waitlisted' && b.button === 'Waitlisted', JSON.stringify(b));
    await w.row(216).locator('.tssp-pass-go').click();
    const c = await w.outcome(216);
    check('a class you are already waitlisted for says so, and nothing is pressed', c.state === 'waitlisted' && c.button === 'Waitlisted' && !(await w.pressed()).includes(216), JSON.stringify(c));
    await w.page.reload();
    await w.page.waitForSelector('.tssp-pass-card', { timeout: 8000 }).catch(() => {});
    const later = await Promise.all([205, 206, 216].map((n) => w.outcome(n, 3000)));
    check('...and all three still say "Waitlisted" after a reload', later.every((r) => r.button === 'Waitlisted'), JSON.stringify(later));
    await w.ctx.close();
  },

  // From a recording of the real site: a full class. The toast says success, then a warning box says it is the waitlist.
  async fullClass() {
    const warn = 'You are enrolled on the waitlist.';
    const w = await world({ classes: [241, 242, 243, 244], say: {
      241: { ...FAST, warn, status: 'Waitlist Active' }, // what the page says after is not known: neither of these may matter
      242: { ...FAST, warn, status: 'Enrolled' },
      243: { ...FAST, warn: 'This class meets at the same time as another one.', status: 'Enrolled' },
      244: { ...FAST, toast: 'Processing', warn: 'You have a time conflict.', status: '' }
    } });
    for (const n of [241, 242]) {
      await w.row(n).locator('.tssp-pass-go').click();
      const r = await w.outcome(n);
      check(`a full class: on the waitlist, in TSS's words, and not "Try again" (Status then "${n === 241 ? 'Waitlist Active' : 'Enrolled'}")`,
        r.state === 'waitlisted' && r.button === 'Waitlisted' && /successful.*You are enrolled on the waitlist\./.test(r.text) && (await w.savedAs(n, 'waitlisted')), JSON.stringify(r));
    }
    await w.row(243).locator('.tssp-pass-go').click();
    const other = await w.outcome(243);
    check('a warning about something else after a success does not make it a failure', other.state === 'enrolled', JSON.stringify(other));
    await w.row(244).locator('.tssp-pass-go').click();
    const no = await w.outcome(244);
    check('a warning with no success before it still does', no.state === 'fail' && /time conflict/.test(no.text), JSON.stringify(no));
    // The page of a class you are waitlisted in: Enroll / Save greyed out, and Drop.
    await w.go(pkg(241), 1500);
    check('its page offers no "Add to pass", and it stays waitlisted', !(await w.page.locator('.tssp-pass-save').count()) && (await w.saved(241)).state === 'waitlisted', JSON.stringify(await w.saved(241)));
    await w.go('#Shell-home', 1000);
    await w.forget();
    await w.page.waitForSelector('.tssp-pass-card', { timeout: 8000 }).catch(() => {});
    const before = (await w.pressed()).length;
    await w.row(241).locator('.tssp-pass-go').click({ timeout: 3000 }).catch(() => {});
    const again = await w.outcome(241);
    check('...and Enroll for it a second time presses nothing', /^(waitlisted|done)$/.test(again.state) && (await w.pressed()).length === before, JSON.stringify(again));
    await w.ctx.close();
  },

  // TSS's Enroll / Save on a full class puts you on its waitlist without asking.
  async waitlistFirst() {
    const warn = 'You are enrolled on the waitlist.';
    const full = { ...FAST, full: true, warn, status: 'Waitlist Active' };
    const w = await world({ classes: [252, 253, 254], say: { 251: full, 252: full, 253: { ...FAST }, 254: full } });
    // Added while full: the page and the home page both say so.
    await w.go(pkg(251), 1200);
    const offer = await w.page.locator('.tssp-pass-save').textContent().catch(() => '');
    await w.page.locator('.tssp-pass-savebtn').click();
    await w.page.waitForFunction(() => /Added to pass/.test(document.querySelector('.tssp-pass-save')?.textContent || ''), null, { timeout: 4000 }).catch(() => {});
    const added = await w.page.locator('.tssp-pass-save').textContent().catch(() => '');
    check('the page of a full class says it is about the waitlist', /join its waitlist \(it is full now\)/.test(offer) && /It is full now, so the button there says "Join waitlist"/.test(added), `${offer} / ${added}`);
    await w.page.waitForTimeout(300);
    await w.go('#Shell-home', 800);
    const row = await w.row(251).textContent();
    check('...and so does the home page, before you tap', (await w.row(251).locator('.tssp-pass-go').textContent()) === 'Join waitlist' && /this puts you on the waitlist/.test(row), row);
    await w.row(251).locator('.tssp-pass-go').click();
    const joined = await w.outcome(251);
    check('"Join waitlist" joins it', joined.state === 'waitlisted' && (await w.pressed()).join() === '251', JSON.stringify([joined, await w.pressed()]));
    // Full by the time you press Enroll: nothing is pressed until you say so.
    await w.forget();
    check('a class with seats when it was added still says Enroll', (await w.row(252).locator('.tssp-pass-go').textContent()) === 'Enroll');
    await w.row(252).locator('.tssp-pass-go').click();
    const stopped = await w.outcome(252);
    check('Enroll on a class that filled up since: nothing is pressed, and it asks', stopped.state === 'full' && stopped.button === 'Join waitlist' && /full now\. Nothing was pressed/.test(stopped.text) && (await w.pressed()).length === 0, JSON.stringify([stopped, await w.pressed()]));
    await w.row(252).locator('.tssp-pass-go').click();
    await w.page.waitForFunction(() => [...document.querySelectorAll('.tssp-pass-row')].some((r) => /ABC-252/.test(r.textContent) && r.dataset.state === 'waitlisted'), null, { timeout: 25000 }).catch(() => {});
    const then = await w.outcome(252, 300);
    check('...then the second tap joins, once', then.state === 'waitlisted' && (await w.pressed()).join() === '252', JSON.stringify([then, await w.pressed()]));
    // "Open and enroll" is an Enroll too.
    await w.forget();
    await w.openAndEnroll(254, full);
    await w.page.waitForTimeout(3500);
    check('"Open and enroll" on a class that is full by now presses nothing either', (await w.pressed()).length === 0 && /ABC-254: This class is full now\./.test(await w.toasts()), `${await w.pressed()} ${await w.toasts()}`);
    // Seats again.
    await w.sw.evaluate(async () => { const { passClasses } = await chrome.storage.local.get('passClasses'); await chrome.storage.local.set({ passClasses: passClasses.map((c) => (c.code === 'ABC-253' ? { ...c, full: true } : c)) }); });
    await w.go(pkg(253), 1500);
    await w.go('#Shell-home', 800);
    check('a class that has seats again says Enroll once you have seen its page', (await w.row(253).locator('.tssp-pass-go').textContent()) === 'Enroll');
    await w.ctx.close();
  },

  async dropped() {
    const w = await world({ classes: [224, 225], say: { 224: FAST, 225: { ...FAST, answerMs: 4000 } } });
    await w.row(224).locator('.tssp-pass-go').click();
    check('enrolled from the home page', (await w.outcome(224)).button === 'Enrolled');
    await w.page.evaluate(() => localStorage.removeItem('mockEnrolled')); // dropped on TSS's page: Enroll / Save is back
    await w.go(pkg(224), 1500);
    await w.page.reload();
    await w.go('#Shell-home');
    await w.page.waitForSelector('.tssp-pass-card', { timeout: 8000 }).catch(() => {});
    const r = await w.outcome(224, 300);
    check('a class dropped since has its Enroll button again', r.button === 'Enroll' && !(await w.saved(224)).state, JSON.stringify(r));
    // The setting turned off in the middle of a run: the hidden page goes, and nothing more is pressed.
    await w.forget();
    await w.row(225).locator('.tssp-pass-go').click();
    await w.page.waitForSelector('iframe.tssp-pass-frame', { state: 'attached', timeout: 5000 });
    await w.setSettings({ passEnroll: false });
    await w.page.waitForTimeout(3500);
    check('turning "Enroll from the home page" off stops a run', (await w.pressed()).length === 0 && !(await w.page.locator('iframe.tssp-pass-frame').count()), `pressed: ${await w.pressed()}`);
    await w.setSettings({ passEnroll: true });
    await w.page.waitForSelector('.tssp-pass-card', { timeout: 5000 }).catch(() => {});
    await w.setSay({ 225: FAST });
    await w.row(225).locator('.tssp-pass-go').click();
    check('...and back on, Enroll works again', (await w.outcome(225)).state === 'enrolled', JSON.stringify(await w.outcome(225, 300)));
    await w.ctx.close();
  },

  // ---------- Another class on screen ----------
  async leaving() {
    const w = await world({ ext: quicker(PASS, { GREY_MS: 3000 }), classes: [210, 211], say: { 210: { loadMs: 100, grey: true }, 211: { loadMs: 100 } } });
    await w.row(210).locator('.tssp-pass-go').click();
    const grey = await w.outcome(210);
    check('a greyed out class: "Open and enroll" is offered', grey.state === 'blocked' && /greyed out/.test(grey.text), JSON.stringify(grey));
    await w.row(210).locator('.tssp-pass-link', { hasText: 'Open and enroll' }).click();
    await w.page.waitForSelector('#op', { timeout: 5000 });
    await w.page.waitForTimeout(500);
    await w.go(pkg(211), 4500);
    check('"Open and enroll" on a greyed out class, then another class: nothing is pressed there', (await w.pressed()).length === 0, `pressed: ${await w.pressed()}`);
    check('...and TS+ says it stopped', /ABC-210: .*[Nn]othing was pressed/.test(await w.toasts()), await w.toasts());
    await w.ctx.close();
  },

  async leavingMidway() {
    const w = await world({ classes: [212, 211], say: { 211: { loadMs: 100 } } });
    await w.openAndEnroll(212, { loadMs: 100, greyAfterPick: true, greyMs: 2500 });
    await w.page.waitForFunction(() => window.__selected >= 1 && !document.getElementById('gradingScaleSelectList'), null, { timeout: 8000 }).catch(() => {});
    await w.go(pkg(211), 3500);
    check('leaving between the grading pick and the press: nothing is pressed in the next class', (await w.pressed()).length === 0, `pressed: ${await w.pressed()}`);
    await w.ctx.close();
  },

  async leavingEarly() {
    const w = await world({ classes: [213] });
    await w.openAndEnroll(213, { loadMs: 1500 });
    await w.page.waitForTimeout(300);
    await w.go('#Shell-home', 700);
    await w.go(pkg(213), 4500);
    check('leaving before the page loads calls "Open and enroll" off: a later visit presses nothing', (await w.pressed()).length === 0, `pressed: ${await w.pressed()}`);
    await w.ctx.close();
  },

  async leavingAfter() {
    const w = await world({ classes: [214] });
    await w.openAndEnroll(214, { loadMs: 100, answerMs: 3000 });
    await w.page.waitForFunction(() => JSON.parse(localStorage.getItem('mockPressed') || '[]').length === 1, null, { timeout: 8000 }).catch(() => {});
    await w.go('#Shell-home', 600);
    const r = await w.outcome(214, 1500);
    check('leaving after the press, before TSS answers: unknown, "Check My Courses"', r.state === 'unknown' && /Check My Courses/.test(r.text), JSON.stringify(r));
    await w.page.waitForTimeout(3500);
    check('...pressed once', (await w.pressed()).join() === '214', `pressed: ${await w.pressed()}`);
    await w.ctx.close();
  },

  async oldPages() {
    const w = await world({ classes: [209, 215], say: { 209: { ...FAST, oldPage: 199 }, 215: { loadMs: 2500 }, 217: { loadMs: 100 } } });
    await w.row(209).locator('.tssp-pass-go').click();
    const r = await w.outcome(209);
    check('an old class page left in the document, hidden: its button is not the one pressed', (await w.pressed()).join() === '209' && r.state === 'enrolled', `pressed: ${await w.pressed()} ${JSON.stringify(r)}`);
    // From one class straight to another, TSS can show the old one until the new one's data is there.
    await w.forget();
    await w.page.evaluate(() => localStorage.setItem('mockKeepOld', '1'));
    await w.go(pkg(217));
    await w.page.waitForSelector('#op', { timeout: 5000 });
    await w.sw.evaluate((key) => chrome.storage.local.set({ passAuto: { key, at: Date.now() } }), keyOf(215));
    await w.go(pkg(215), 2000);
    check('"Open and enroll" waits for its own class while the last one is still on screen', !(await w.pressed()).includes(217), `pressed: ${await w.pressed()}`);
    await w.page.waitForFunction(() => (JSON.parse(localStorage.getItem('mockPressed') || '[]')).length > 0, null, { timeout: 8000 }).catch(() => {});
    check('...and then enrolls in it', (await w.pressed()).join() === '215', `pressed: ${await w.pressed()}`);
    await w.ctx.close();
  },

  async starOfTheLastClass() {
    // 230 is starred and on the pass. 231 is on the pass without the star; 232 is neither. Going straight from 230 to each of them,
    // TSS still shows 230, star and all, until the next class is there.
    const w = await world({ classes: [231], say: { 230: { loadMs: 100 }, 231: { loadMs: 1200 }, 232: { loadMs: 1200 } } });
    await w.page.evaluate(() => { localStorage.setItem('mockKeepOld', '1'); localStorage.setItem('mockWish', '[230]'); });
    // The page shows a change first and stores it a moment later.
    const list = async () => { await w.page.waitForTimeout(250); return w.sw.evaluate(async () => (await chrome.storage.local.get('passClasses')).passClasses.map((c) => `${c.key.split('/')[4]}:${c.code}`).sort().join()); };
    await w.go(pkg(230));
    await w.page.waitForFunction(() => document.querySelector('.tssp-pass-savebtn'), null, { timeout: 6000 }).catch(() => {});
    await w.page.locator('.tssp-pass-savebtn').click();
    await w.page.waitForFunction(() => /Added to pass/.test(document.querySelector('.tssp-pass-save')?.textContent || ''), null, { timeout: 6000 }).catch(() => {});
    check('a starred class is saved', (await list()) === '230:ABC-230,231:ABC-231', await list());
    await w.go(pkg(231), 3000);
    check('straight from it to a class saved without the star: that one stays saved', (await list()) === '230:ABC-230,231:ABC-231', await list());
    check('...and says so', /Added to pass/.test(await w.page.locator('.tssp-pass-save').textContent().catch(() => '')));
    await w.go(pkg(230), 1500);
    // The browser tells of a new address a moment after it changed; TS+ can look at the page in between.
    await w.page.evaluate((h) => {
      addEventListener('hashchange', (e) => { e.stopImmediatePropagation(); setTimeout(() => dispatchEvent(new HashChangeEvent('hashchange', { oldURL: e.oldURL, newURL: e.newURL })), 600); }, { capture: true, once: true });
      location.hash = h;
      document.body.append(document.createElement('i')); // something changes, so TS+ looks
    }, pkg(231));
    await w.page.waitForTimeout(3500);
    check('...also when TS+ looks before the browser has told of the new address', (await list()) === '230:ABC-230,231:ABC-231', await list());
    await w.go(pkg(230), 1500);
    await w.go(pkg(232), 3000);
    check('straight from it to a class not starred: that one is not saved, under either name', (await list()) === '230:ABC-230,231:ABC-231', await list());
    check('...and TS+ never asks to add a class for the last one\'s star', !/wishlist/.test(await w.toasts()), await w.toasts());
    await w.ctx.close();
  },

  // ---------- Time limits ----------
  async greyForever() {
    const w = await world({ ext: quicker(PASS, { GREY_MS: 2500 }), classes: [218] });
    await w.openAndEnroll(218, { loadMs: 100, greyAfterPick: true, greyMs: 9000 });
    await w.page.waitForTimeout(6500);
    check('"Open and enroll" ends when Enroll / Save stays greyed out after the grading pick', /ABC-218: .*greyed out/.test(await w.toasts()), await w.toasts());
    await w.page.waitForTimeout(5500);
    check('...so nothing is pressed when it comes alive later', (await w.pressed()).length === 0, `pressed: ${await w.pressed()}`);
    await w.ctx.close();
  },

  async lateFrame() {
    // The hidden page's own steps together must not outlast the home page's patience.
    const w = await world({ ext: quicker(PASS, { LOAD_MS: 4000, ANSWER_MS: 1500 }), classes: [219, 220], say: { 219: { loadMs: 100, greyAfterPick: true, greyMs: 14700 }, 220: { loadMs: 100, answerMs: 5000 } } });
    await w.row(219).locator('.tssp-pass-go').click();
    const r = await w.outcome(219, 40000);
    const before = (await w.pressed()).length;
    await w.page.waitForTimeout(2500);
    check('once a run is reported over, nothing is pressed any more', before === (await w.pressed()).length && before === 0, `${JSON.stringify(r)} pressed: ${await w.pressed()}`);
    await w.forget();
    await w.row(220).locator('.tssp-pass-go').click();
    const slow = await w.outcome(220);
    check('while TSS says "Processing your request", TS+ keeps waiting for the answer', slow.state === 'enrolled', JSON.stringify(slow));
    await w.ctx.close();
  },

  // ---------- Two tabs ----------
  // From a recording on a phone: "Remove" did nothing, twice. Another tab had its turn at storing and did not
  // finish it (phones put tabs to sleep), and the pass times read meanwhile brought the class back.
  async sleepingTab() {
    const w = await world({ classes: [245, 246] });
    const other = await w.tab();
    await other.evaluate(() => { navigator.locks.request('tssp-passClasses', () => new Promise(() => {})); });
    const rows = () => w.page.locator('.tssp-pass-row').count();
    const list = () => w.sw.evaluate(async () => (await chrome.storage.local.get('passClasses')).passClasses.length);
    // Pass times read again, with nothing new for the card: its buttons stay the ones under your finger.
    const same = await w.page.evaluate(() => { window.was = document.querySelector('.tssp-pass-link'); return Boolean(window.was); });
    await w.sw.evaluate(async () => { const { passTimes } = await chrome.storage.local.get('passTimes'); await chrome.storage.local.set({ passTimes: [...passTimes, { term: '2027/2028 fall', name: 'First Pass', opens: 1, closes: 2 }] }); });
    await w.page.waitForTimeout(600);
    check('the card is not drawn again when nothing on it changed', same && await w.page.evaluate(() => document.querySelector('.tssp-pass-link') === window.was));
    await w.page.locator('.tssp-pass-link', { hasText: 'Remove' }).first().click();
    await w.page.waitForTimeout(100);
    const at100 = await rows();
    await w.sw.evaluate(async () => { const { passTimes } = await chrome.storage.local.get('passTimes'); await chrome.storage.local.set({ passTimes: passTimes.map((p) => ({ ...p, closes: p.closes - 1000 })) }); });
    await w.page.waitForTimeout(700);
    check('"Remove" takes the class away at once, and it stays away while that is being stored', at100 === 1 && (await rows()) === 1 && (await list()) === 2, `${at100} ${await rows()} stored ${await list()}`);
    await w.page.waitForTimeout(3500);
    check('...which does not wait forever for a tab that is asleep', (await list()) === 1 && (await rows()) === 1, `${await rows()} stored ${await list()}`);
    await w.ctx.close();
  },

  async twoTabs() {
    const w = await world({ classes: [221], say: { 221: { loadMs: 400, answerMs: 1500 }, 151: { loadMs: 100 }, 152: { loadMs: 100 } } });
    const other = await w.tab();
    await other.waitForSelector('.tssp-pass-card', { timeout: 8000 }).catch(() => {});
    await Promise.all([w.page, other].map((p) => p.evaluate(() => document.querySelector('.tssp-pass-go').click())));
    const both = [await w.outcome(221), await w.outcome(221, 25000, other)];
    check('Enroll for the same class in two tabs at once presses it once', (await w.pressed()).join() === '221', `pressed: ${await w.pressed()} ${JSON.stringify(both)}`);
    check('...and both tabs end up saying so', both.every((r) => /^(enrolled|done)$/.test(r.state)), JSON.stringify(both));
    await w.go(pkg(151));
    await other.evaluate((h) => { location.hash = h; }, pkg(152));
    for (const p of [w.page, other]) await p.waitForSelector('.tssp-pass-savebtn', { timeout: 8000, state: 'attached' });
    const at = Date.now() + 600;
    await Promise.all([w.page, other].map((p) => p.evaluate((t) => new Promise((r) => { setTimeout(() => { document.querySelector('.tssp-pass-savebtn').click(); r(); }, t - Date.now()); }), at)));
    await w.page.waitForTimeout(800);
    const codes = await w.sw.evaluate(async () => (await chrome.storage.local.get('passClasses')).passClasses.map((c) => c.code).sort());
    check('saving a class in each of two tabs at the same moment keeps both', codes.join() === 'ABC-151,ABC-152,ABC-221', codes.join());
    await w.ctx.close();
  }
};

const only = process.argv.slice(2).filter((a) => a in groups);
await Promise.all(Object.entries(groups).filter(([name]) => !only.length || only.includes(name)).map(async ([name, run]) => {
  try {
    await run();
  } catch (e) {
    check(`${name} ran to the end`, false, String(e && e.message).split('\n')[0]);
  }
}));
done();
