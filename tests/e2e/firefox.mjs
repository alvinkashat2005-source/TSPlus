// Runs the built Firefox add-on (dist/firefox) in real Firefox through geckodriver,
// against the mock TSS page served over HTTPS on this machine.
//
//   npm run build
//   FIREFOX_BIN=/path/to/firefox GECKODRIVER=/path/to/geckodriver node tests/e2e/firefox.mjs [screenshotDir]
//
// Needs `openssl` and permission to listen on port 443 (Firefox is told that
// tss.ucsd.edu resolves to 127.0.0.1).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import https from 'node:https';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const addonDir = path.join(root, 'dist/firefox');
const shots = process.argv[2];
const FIREFOX = process.env.FIREFOX_BIN || 'firefox';
const GECKODRIVER = process.env.GECKODRIVER || 'geckodriver';
const PORT = 4444 + Math.floor(Math.random() * 1000);
const ADDON_UUID = '7f3c1c2e-5d1a-4b8e-9a52-0c6f2f4b9e11';

if (!fs.existsSync(path.join(addonDir, 'manifest.json'))) {
  console.error('Run `npm run build` first.');
  process.exit(2);
}
const addonId = JSON.parse(fs.readFileSync(path.join(addonDir, 'manifest.json'), 'utf8')).browser_specific_settings.gecko.id;

// ---------- HTTPS server for the mock page ----------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tssp-ff-'));
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=tss.ucsd.edu',
  '-addext', 'subjectAltName=DNS:tss.ucsd.edu,DNS:sis.ucsd.edu',
  '-keyout', path.join(tmp, 'key.pem'), '-out', path.join(tmp, 'cert.pem')], { stdio: 'ignore' });
const mock = fs.readFileSync(path.join(here, 'mock-tss.html'));
const mockPages = fs.readFileSync(path.join(here, 'mock-pages.html'));
const mockShell = fs.readFileSync(path.join(here, 'mock-shell.html'));
const mockPass = fs.readFileSync(path.join(here, 'mock-pass.html'));
const server = https.createServer({ key: fs.readFileSync(path.join(tmp, 'key.pem')), cert: fs.readFileSync(path.join(tmp, 'cert.pem')) },
  (req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(req.url.startsWith('/passtest') ? mockPass : req.url.startsWith('/pages') ? mockPages : req.url.startsWith('/shell') ? mockShell : mock); });
await new Promise((resolve, reject) => server.listen(443, '127.0.0.1', resolve).on('error', reject));

// ---------- geckodriver / WebDriver helpers ----------
const driver = spawn(GECKODRIVER, ['--port', String(PORT), '--log', 'error'], {
  stdio: 'ignore',
  env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' } // lets the test open moz-extension:// pages
});
const base = `http://127.0.0.1:${PORT}`;
async function wd(method, url, body) {
  const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const json = await res.json();
  if (json.value && json.value.error) throw new Error(`${url}: ${json.value.error}: ${json.value.message}`);
  return json.value;
}
for (let i = 0; i < 50; i++) {
  try { await fetch(base + '/status'); break; } catch { await new Promise((r) => setTimeout(r, 100)); }
}

const session = await wd('POST', '/session', {
  capabilities: {
    alwaysMatch: {
      acceptInsecureCerts: true,
      'moz:firefoxOptions': {
        binary: FIREFOX,
        args: ['-headless', '-remote-allow-system-access'],
        env: { MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' },
        prefs: {
          'network.proxy.type': 0,
          'network.trr.mode': 5,
          'network.dns.localDomains': 'tss.ucsd.edu,sis.ucsd.edu',
          'dom.disable_open_during_load': false, // lets the test page open a tab, like "Go To Enrollment" does
          'extensions.webextensions.uuids': JSON.stringify({ [addonId]: ADDON_UUID })
        }
      }
    }
  }
});
const S = `/session/${session.sessionId}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exec = (script, args = []) => wd('POST', `${S}/execute/sync`, { script, args });
// WebDriver will not navigate to moz-extension:// pages, so load those from the browser chrome.
async function go(url) {
  if (!url.startsWith('moz-extension:')) return wd('POST', `${S}/url`, { url });
  await wd('POST', `${S}/moz/context`, { context: 'chrome' });
  try {
    await wd('POST', `${S}/execute/sync`, {
      script: `gBrowser.selectedBrowser.loadURI(Services.io.newURI(arguments[0]), { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });`,
      args: [url]
    });
  } finally {
    await wd('POST', `${S}/moz/context`, { context: 'content' });
  }
  for (let i = 0; i < 50; i++) {
    await sleep(100);
    const here = await wd('GET', `${S}/url`).catch(() => '');
    if (here === url) break;
  }
  await sleep(300);
}
const shot = async (name) => {
  if (!shots) return;
  fs.writeFileSync(path.join(shots, name), Buffer.from(await wd('GET', `${S}/screenshot`), 'base64'));
};
const shadow = (js) => exec(`const r = document.getElementById('tssplus-root'); const s = r && r.shadowRoot; ${js}`);
const shadowClick = (text) => shadow(`[...s.querySelectorAll('button')].find((b) => b.textContent.includes(${JSON.stringify(text)})).click();`);

let failures = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
  if (!ok) failures++;
};

try {
  await wd('POST', `${S}/moz/addon/install`, { path: addonDir, temporary: true });
  check('add-on installed in Firefox', true);
  const caps = session.capabilities;
  console.log(`      Firefox ${caps.browserVersion}`);

  // Settings live in extension storage; change them from the add-on's own page.
  const popupUrl = `moz-extension://${ADDON_UUID}/src/popup/options.html`;
  const setSettings = async (patch) => {
    await go(popupUrl);
    await exec(`return (async () => {
      const cur = (await chrome.storage.sync.get('settings')).settings || {};
      await chrome.storage.sync.set({ settings: Object.assign(cur, ${JSON.stringify(patch)}) });
    })()`);
  };

  await go(popupUrl);
  await sleep(500);
  const access = await exec(`return document.getElementById('access').hidden`);
  check('host access granted at install (no prompt shown)', access === true);
  check('options page renders settings', (await exec(`return document.querySelectorAll('#choices .opt').length`)) === 6);

  // TSS's enrollment page formats dates in the time zone "PST": Chrome accepts it, Firefox throws.
  const PST_PROBE = `const out = {};
    try { out.str = new Date(Date.UTC(2027, 0, 11, 20)).toLocaleString('en-US', { timeZone: 'PST' }); } catch (e) { out.str = 'throws: ' + e.message; }
    try { out.dtf = new Intl.DateTimeFormat('en-US', { timeZone: 'pst' }).resolvedOptions().timeZone; } catch (e) { out.dtf = 'throws'; }
    try { out.call = Intl.DateTimeFormat('en-US', { timeZone: 'PST', hour: 'numeric' }).format(Date.UTC(2027, 0, 11, 20)); } catch (e) { out.call = 'throws'; }
    try { new Intl.DateTimeFormat('en-US', { timeZone: 'Not/AZone' }); out.bad = 'accepted'; } catch (e) { out.bad = e instanceof RangeError ? 'RangeError' : 'other'; }
    out.time = new Date(0).toLocaleTimeString('en-US', { timeZone: 'UTC' });
    return out;`;
  await go('about:blank');
  const pstPlain = await exec(PST_PROBE);
  check('plain Firefox rejects the time zone "PST" (the TSS bug)', /^throws/.test(pstPlain.str), JSON.stringify(pstPlain));

  await go('https://tss.ucsd.edu/fiori#Shell-home');
  // Run in the page itself, like TSS's code (WebDriver scripts get a sandbox with its own Date and Intl).
  const pst = await exec(`const el = document.createElement('script');
    el.textContent = 'document.documentElement.dataset.pst = JSON.stringify((function () {' + arguments[0] + '})())';
    document.documentElement.append(el); el.remove();
    const out = JSON.parse(document.documentElement.dataset.pst); delete document.documentElement.dataset.pst; return out;`, [PST_PROBE]);
  check('on TSS, "PST" works as Los Angeles time, as in Chrome',
    pst.str === '1/11/2027, 12:00:00 PM' && pst.dtf === 'America/Los_Angeles' && pst.call === '12 PM', JSON.stringify(pst));
  check('real time zone errors and ordinary dates are unchanged', pst.bad === 'RangeError' && pst.time === '12:00:00 AM', JSON.stringify(pst));
  for (let i = 0; i < 30 && !(await exec(`return !!document.getElementById('tssplus-root')`)); i++) await sleep(200);
  check('content scripts run on tss.ucsd.edu', await exec(`return !!document.getElementById('tssplus-root')`));
  check('no floating TS+ button', (await shadow(`return s.querySelectorAll('.launcher').length`)) === 0);
  check('UCSD colors applied', await exec(`return document.documentElement.classList.contains('tssp-triton')`));

  // Smart course search
  const input = await wd('POST', `${S}/element`, { using: 'css selector', value: '#sf' });
  const elId = Object.values(input)[0];
  await wd('POST', `${S}/element/${elId}/value`, { text: 'cse 12\uE007' });
  await sleep(200);
  const sfVal = await exec(`return document.getElementById('sf').value`);
  check('course code normalized', sfVal === 'CSE-012', JSON.stringify(sfVal));

  // Ctrl+K palette
  await wd('POST', `${S}/actions`, { actions: [{ type: 'key', id: 'kb', actions: [
    { type: 'keyDown', value: '\uE009' }, { type: 'keyDown', value: 'k' }, { type: 'keyUp', value: 'k' }, { type: 'keyUp', value: '\uE009' }] }] });
  await sleep(300);
  check('palette opens with Ctrl+K', (await shadow(`return s.querySelectorAll('.pal').length`)) === 1);
  await wd('POST', `${S}/actions`, { actions: [{ type: 'key', id: 'kb', actions: [...'academic h'].flatMap((c) => [{ type: 'keyDown', value: c }, { type: 'keyUp', value: c }]).concat([{ type: 'keyDown', value: '\uE007' }, { type: 'keyUp', value: '\uE007' }]) }] });
  await sleep(300);
  check('palette opened the tile', (await exec(`return window.__clicked`)) === 'history');

  // Class planner: a button on the home card opens My Timetable with the planner built into the page.
  const plan = (js) => exec(`const s = document.getElementById('tssp-planner')?.shadowRoot; ${js}`);
  await exec(`document.querySelector('.tssp-plan-btn').click()`);
  await sleep(1500);
  const planNote = await plan(`return s ? s.querySelector('.sync-note')?.textContent || '' : 'no planner'`);
  check('planner is in My Timetable and filled itself in', (await exec(`return location.hash`)) === '#ZTimetable-display' && (await plan(`return s.querySelectorAll('.course').length`)) === 3 && /From your timetable/.test(planNote), planNote);
  check('planner draws 9 blocks', (await plan(`return s.querySelectorAll('.blk').length`)) === 9);
  check('TSS\'s calendar steps aside while the planner shows', await exec(`return getComputedStyle(document.getElementById('timetable')).display === 'none'`));
  await shot('ff-planner-desktop.png');

  // Phone-width layout: one day at a time.
  await wd('POST', `${S}/window/rect`, { width: 420, height: 900 });
  await sleep(500);
  check('phone width shows day picker', (await plan(`return s.querySelectorAll('.day-picker button').length`)) === 5);
  await plan(`[...s.querySelectorAll('.day-picker button')].find((b) => b.textContent.startsWith('Mon')).click()`);
  await sleep(200);
  check('phone width shows one day (Mon: 2 blocks)', (await plan(`return s.querySelectorAll('.blk').length`)) === 2);
  await shot('ff-planner-phone.png');
  await plan(`[...s.querySelectorAll('.seg button')].find((b) => b.textContent === 'Timetable').click()`);
  await sleep(200);
  check('phone width: "Timetable" shows the week as a list', await plan(`return !!s.querySelector('.tt-nav') && getComputedStyle(document.getElementById('timetable')).display === 'none'`));
  await shot('ff-timetable-list.png');
  await plan(`s.querySelector('.tt-switch .btn').click()`);
  await sleep(300);
  check('"Show TSS\'s grid" brings TSS\'s calendar back', await exec(`return getComputedStyle(document.getElementById('timetable')).display !== 'none'`));
  await plan(`s.querySelector('.tt-switch .btn').click()`);
  await sleep(200);
  await plan(`[...s.querySelectorAll('.seg button')].find((b) => b.textContent === 'Class planner').click()`);
  await exec(`location.hash = '#Shell-home'`);
  await sleep(300);

  // Home page tidy-up at phone width (cards shaped like the real Overview Page)
  for (let i = 0; i < 30 && !(await exec(`return !!document.querySelector('#card01 [data-tssp-grid]')`)); i++) await sleep(200);
  check('main campus mode hides the Extended Studies card', await exec(`return getComputedStyle(document.getElementById('card02')).display === 'none'`));
  const grid = await exec(`const ul = document.querySelector('#card01 ul'); return { d: getComputedStyle(ul).display, n: ul.querySelectorAll('[data-tssp-tile]').length }`);
  check('phone width turns links into an icon grid, More Links included', grid.d === 'grid' && grid.n === 8 + 6, JSON.stringify(grid));
  check('More Links card is gone on phones', await exec(`return getComputedStyle(document.getElementById('card03')).display === 'none'`));
  const gaps = await exec(`const r = ['card08', 'card01', 'card05'].map((id) => document.getElementById(id).getBoundingClientRect()); return [Math.round(r[1].top - r[0].bottom), Math.round(r[2].top - r[1].bottom)]`);
  check('cards stack in order with no holes', gaps.every((g) => g >= -1 && g < 30), JSON.stringify(gaps));
  await exec(`document.getElementById('ovp-scroll').scrollTop = 0`);
  await sleep(200);
  await shot('ff-home-phone.png');

  // Other TSS pages at phone width (shaped like the real ones)
  await go('https://tss.ucsd.edu/pages#YStudent-myAcademicHistory');
  for (let i = 0; i < 25 && !(await exec(`return !!document.querySelector('.tssp-filter-toggle')`)); i++) await sleep(200);
  const pages = await exec(`const sub = [...document.querySelectorAll('#ah-body > .sapMListTblSubRow')].find((r) => !r.textContent.includes('writing requirement'));
    return { pop: Math.round(sub.getBoundingClientRect().height), lines: new Set([...sub.querySelectorAll('.sapMListTblSubCntRow')].map((r) => Math.round(r.getBoundingClientRect().top))).size,
      btn: document.querySelector('.tssp-filter-toggle')?.textContent, photo: Math.round(document.getElementById('ah-photo').getBoundingClientRect().width),
      cal: Math.round(document.getElementById('tt-cal').getBoundingClientRect().width), vw: document.documentElement.clientWidth }`);
  check('table details sit 3 to a line', pages.lines === 2 && pages.pop < 100, JSON.stringify(pages));
  check('unused filters fold behind "More filters"', pages.btn === 'More filters (10)', JSON.stringify(pages));
  check('header photo shrinks and the timetable fills the width', pages.photo === 64 && pages.cal === pages.vw, JSON.stringify(pages));
  const ah = await exec(`const box = document.querySelector('[data-tssp-ah=terms]');
    return { gpa: box && box.querySelector('.tssp-ah-big').textContent, terms: box ? [...box.querySelectorAll('.tssp-ah-term-name')].map((t) => t.textContent) : [],
      noteHidden: getComputedStyle(document.getElementById('ah-term-note')).display === 'none', cum: !!document.querySelector('[data-tssp-ah=cumulative] .tssp-ah-table') }`);
  const soc = await exec(`return { facts: document.querySelector('.tssp-soc-facts')?.textContent, seats: document.querySelector('.tssp-soc-seats')?.textContent,
    lines: document.querySelectorAll('#soc-events-body .tssp-soc-meet').length, enrollH: Math.round(document.querySelector('#soc-enroll .sapMBtnInner').getBoundingClientRect().height),
    chip: document.querySelector('#soc-prof + .tssp-rmp')?.getAttribute('data-state') }`);
  check('Schedule of Classes tidied, with a ratings chip', soc.facts === 'Upper Division · 4 units' && soc.seats === '25 of 196 seats open · 0 waitlisted' && soc.lines === 3 && soc.enrollH >= 44 && ['noperm', 'error', 'none', 'loading'].includes(soc.chip), JSON.stringify(soc));
  check('Academic History shows GPA and term summaries in place of TSS\'s notes', ah.gpa === '3.666' && ah.noteHidden && ah.cum && ah.terms.join('|') === 'Fall Quarter 2025|Winter Quarter 2025|Fall Quarter 2024', JSON.stringify(ah));
  // The launchpad frame (see mock-shell.html)
  await go('https://tss.ucsd.edu/shell#YStudent-Overview');
  for (let i = 0; i < 25 && !(await exec(`return document.documentElement.classList.contains('tssp-autohead')`)); i++) await sleep(200);
  await sleep(500);
  const sh1 = await exec(`return { back: getComputedStyle(document.querySelector('#backBtn .sapUshellShellHeadItmCntnt'), '::before').color,
    gap: Math.round(document.querySelector('#card0 .sapOvpBaseCard').getBoundingClientRect().top - document.getElementById('ovp-scroll').getBoundingClientRect().top) }`);
  check('back button shows on the navy bar, no empty band above the cards', sh1.back === 'rgb(255, 255, 255)' && sh1.gap === 8, JSON.stringify(sh1));
  await exec(`window.dispatchEvent(new Event('touchstart'))`); // a finger: until then the home page keeps to the top while it opens
  for (const y of [40, 120, 200, 300]) { await exec(`document.getElementById('ovp-scroll').scrollTop = ${y}`); await sleep(150); }
  await sleep(500);
  const hidden = await exec(`return Math.round(document.getElementById('header-shellArea').getBoundingClientRect().bottom)`);
  for (const y of [270, 230, 190]) { await exec(`document.getElementById('ovp-scroll').scrollTop = ${y}`); await sleep(150); }
  await sleep(500);
  const back = await exec(`return Math.round(document.getElementById('header-shellArea').getBoundingClientRect().bottom)`);
  check('top bar slides away scrolling down and back scrolling up', hidden <= 0 && back === 52, JSON.stringify({ hidden, back }));
  const cal = await exec(`return { t1: document.getElementById('time1').textContent, input: document.getElementById('time-input').value,
    cal: Math.round(document.getElementById('cal').getBoundingClientRect().width), card: Math.round(document.querySelector('#cardcal .sapOvpBaseCard').getBoundingClientRect().width),
    dot: Math.round(document.querySelector('#cal-d7 .sapUiCalSpecialDate').getBoundingClientRect().width), weekend: getComputedStyle(document.querySelector('#cal .sapUiCalItemWeekEnd')).backgroundColor }`);
  check('12-hour class times and a calendar that fills the card', cal.t1 === '11:00 AM - 12:20 PM (1h 20m)' && cal.input === '08:00 - 09:00' && cal.cal >= Math.min(cal.card - 40, 420) && cal.dot === 6 && cal.weekend === 'rgba(0, 0, 0, 0)', JSON.stringify(cal));
  await go('https://tss.ucsd.edu/fiori#Shell-home');
  await sleep(800);
  await wd('POST', `${S}/window/rect`, { width: 1280, height: 900 });

  // "Go To Enrollment" opens a new tab; there TSS's back button does nothing, so TS+ closes the tab.
  await go('https://tss.ucsd.edu/fiori#YSchedule-view');
  await sleep(800);
  const firstTab = await wd('GET', `${S}/window`);
  await exec(`window.open('https://tss.ucsd.edu/fiori#ZUSModule-display?TileType=MYMOD&/Detail/EventPackage/SM/1', '_blank')`);
  let handles = [];
  for (let i = 0; i < 20 && handles.length < 2; i++) { await sleep(200); handles = await wd('GET', `${S}/window/handles`); }
  const enrollTab = handles.find((hd) => hd !== firstTab);
  await wd('POST', `${S}/window`, { handle: enrollTab });
  for (let i = 0; i < 30 && !(await exec(`return !!document.getElementById('tssplus-root')`)); i++) await sleep(200);
  await exec(`document.body.insertAdjacentHTML('afterbegin', '<a id="backBtn" role="button" style="display:block;width:44px;height:44px">&lt;</a>')`);
  const backEl = Object.values(await wd('POST', `${S}/element`, { using: 'css selector', value: '#backBtn' }))[0];
  await wd('POST', `${S}/element/${backEl}/click`, {});
  for (let i = 0; i < 20 && handles.includes(enrollTab); i++) { await sleep(200); handles = await wd('GET', `${S}/window/handles`); }
  check('back in a tab TSS opened, with nowhere to go: the tab closes', !handles.includes(enrollTab) && handles.includes(firstTab), JSON.stringify(handles.length));
  await wd('POST', `${S}/window`, { handle: firstTab });

  // Enrollment window reminders: Firefox refuses a notification with an option it does not know. Without a
  // screen it closes each one at once, so what counts is that there was one.
  await setSettings({ reminders: [] });
  await exec(`window.notes = []; for (const e of ['onShown', 'onClosed']) chrome.notifications[e].addListener((id) => window.notes.push(id))`);
  await exec(`return chrome.storage.sync.get('settings').then(({ settings }) => chrome.storage.sync.set({ settings: { ...settings, reminders: [{ id: 'ff1', label: 'First pass', at: new Date(Date.now() + 62000).toISOString() }] } }))`);
  let noted = false;
  for (let i = 0; i < 40 && !noted; i++) { await sleep(250); noted = await exec(`return window.notes.includes('open|ff1')`); }
  check('a reminder shows up as a notification', noted);
  await setSettings({ reminders: [] });

  // Pass enroll: Enroll on the home card presses TSS's button in a hidden frame and reports its answer.
  await go(popupUrl);
  await exec(`return chrome.storage.local.set({
    passClasses: [{ key: '/Detail/EventPackage/SM/125/0/2026/3', hash: 'ZUSModule-display?TileType=MYMOD&/Detail/EventPackage/SM/125/0/2026/3/?', code: 'ABC-125', title: 'Example Studies 125', grading: 'Letter Grade', term: '2026/2027 winter' }],
    passTimes: [{ term: '2026/2027 winter', name: 'Second Pass', opens: 1, closes: Date.now() + 864e5 }]
  })`);
  await go('https://tss.ucsd.edu/passtest#Shell-home');
  for (let i = 0; i < 30 && !(await exec(`return !!document.querySelector('.tssp-pass-go')`)); i++) await sleep(200);
  await exec(`document.querySelector('.tssp-pass-go').click()`);
  let passState = '';
  for (let i = 0; i < 60 && !/^(enrolled|fail|ask|noframe|noload|unknown)$/.test(passState); i++) { await sleep(250); passState = await exec(`return document.querySelector('.tssp-pass-row')?.getAttribute('data-state') || ''`); }
  const passText = await exec(`return document.querySelector('.tssp-pass-row')?.textContent || ''`);
  check('pass enroll: Enroll on the home card enrolls through a hidden frame, with TSS\'s answer', passState === 'enrolled' && /Your (booking|enrollment) was successful/.test(passText) && (await exec(`return location.hash`)) === '#Shell-home', `${passState} ${passText}`);
  // The same class in two tabs at once: one of them waits, and finds you enrolled.
  await exec(`localStorage.clear(); localStorage.setItem('mockSay', JSON.stringify({ 125: { loadMs: 500, answerMs: 1500 } }))`);
  await go(popupUrl);
  await exec(`return chrome.storage.local.get('passClasses').then(({ passClasses }) => chrome.storage.local.set({ passClasses: passClasses.map((c) => ({ ...c, state: '' })) }))`);
  await go('https://tss.ucsd.edu/passtest#Shell-home');
  const tab1 = await wd('GET', `${S}/window`);
  const { handle: tab2 } = await wd('POST', `${S}/window/new`, { type: 'tab' });
  await wd('POST', `${S}/window`, { handle: tab2 });
  await go('https://tss.ucsd.edu/passtest#Shell-home');
  for (const t of [tab2, tab1]) {
    await wd('POST', `${S}/window`, { handle: t });
    for (let i = 0; i < 30 && !(await exec(`return !!document.querySelector('.tssp-pass-go')`)); i++) await sleep(200);
    await exec(`document.querySelector('.tssp-pass-go').click()`);
  }
  const ended = {};
  for (const t of [tab1, tab2]) {
    await wd('POST', `${S}/window`, { handle: t });
    for (let i = 0; i < 80 && !/^(enrolled|done|fail|ask|noframe|noload|unknown)$/.test(ended[t] || ''); i++) { await sleep(250); ended[t] = await exec(`return document.querySelector('.tssp-pass-row')?.getAttribute('data-state') || ''`); }
  }
  check('the same class enrolled from two tabs at once is pressed once', (await exec(`return localStorage.mockPressed`)) === '[125]' && Object.values(ended).every((x) => /^(enrolled|done)$/.test(x)), JSON.stringify([await exec(`return localStorage.mockPressed`), Object.values(ended)]));
  await wd('POST', `${S}/window`, { handle: tab2 });
  await wd('DELETE', `${S}/window`);
  await wd('POST', `${S}/window`, { handle: tab1 });
  await go(popupUrl);
  await exec(`return chrome.storage.local.remove(['passClasses', 'passTimes'])`);

  // Theme through the UI5 bridge in the page's own world.
  await setSettings({ theme: 'sap_horizon_dark' });
  await go('https://tss.ucsd.edu/fiori#Shell-home');
  await sleep(1200);
  check('dark theme applied through UI5 (main world script)', (await exec(`return window.__theme`)) === 'sap_horizon_dark');
  check('dark theme keeps the UC San Diego logo', (await exec(`return document.getElementById('shell-header-icon').src`)) === 'https://tss.ucsd.edu/ucsd-logo.png');

  // Selected text in the calendar, dragged: Firefox names the text itself as what is dragged. TSS's drag code (a copy of how it
  // listens) must not be left holding the card, also when the calendar draws its days again meanwhile.
  await setSettings({ theme: 'default' });
  await go('https://tss.ucsd.edu/fiori#YStudent-Overview');
  await sleep(1500);
  const spot = await exec(`
    const root = document.querySelector('.sapUshellEasyScanLayout');
    const st = (window.__drag = { held: false, dragged: 0, native: 0 });
    root.addEventListener('mousedown', () => { st.held = true; });
    root.addEventListener('mousemove', () => { if (st.held) st.dragged++; }, true);
    root.addEventListener('mouseup', () => { st.held = false; });
    window.addEventListener('dragstart', (e) => { if (!e.defaultPrevented) st.native++; });
    const cal = document.querySelector('.sapUiCal');
    cal.innerHTML = '<div style="font-size:30px">14 15 16 17</div>';
    cal.scrollIntoView({ block: 'center' });
    getSelection().selectAllChildren(cal);
    const range = getSelection().getRangeAt(0).getBoundingClientRect();
    const r = cal.firstChild.getBoundingClientRect();
    return { x: Math.round(r.left + 40), y: Math.round(r.top + 18), ok: range.width > 0 };`);
  const move = (x, y) => ({ type: 'pointerMove', x, y, duration: 30, origin: 'viewport' });
  const mouse = (actions) => wd('POST', `${S}/actions`, { actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions }] });
  await mouse([move(spot.x, spot.y), { type: 'pointerDown', button: 0 }, move(spot.x + 5, spot.y + 4), move(spot.x + 20, spot.y + 12), move(spot.x + 40, spot.y + 30)]);
  await exec(`const cal = document.querySelector('.sapUiCal'); cal.innerHTML = cal.innerHTML.replace('14', '13');`);
  await mouse([move(spot.x + 50, spot.y + 30), { type: 'pointerUp', button: 0 }, move(spot.x + 10, spot.y + 10), move(spot.x + 40, spot.y + 30), move(spot.x + 60, spot.y + 40)]);
  const held = await exec(`return window.__drag`);
  check('home: dragging selected text in the calendar moves nothing', spot.ok && !held.held && held.dragged === 0 && held.native === 0, JSON.stringify(held));
} catch (e) {
  console.log('ERROR', e.message);
  failures++;
  // Show what Firefox logged, to make failures debuggable.
  try {
    await wd('POST', `${S}/moz/context`, { context: 'chrome' });
    const msgs = await wd('POST', `${S}/execute/sync`, {
      script: `return Services.console.getMessageArray().map((m) => m.message || String(m)).filter((m) => /TS\\+|tssplus|moz-extension|Error/i.test(m)).slice(-15)`,
      args: []
    });
    console.log('Firefox console:\n  ' + msgs.join('\n  '));
  } catch (_) {}
} finally {
  await wd('DELETE', S).catch(() => {});
  driver.kill();
  server.close();
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
