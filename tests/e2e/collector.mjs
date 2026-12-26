// The TSS Collector (tools/collector), a testing tool of its own, loaded beside TS+ and alone. Made-up pages only.
// Not part of run.mjs: node tests/e2e/collector.mjs [screenshotDir]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, here, extPath, shots, check, done } from './common.mjs';
import { read, serve } from '../../tools/replay.mjs';

const tool = path.join(extPath, 'tools/collector');
// A copy with the access that "Allow pictures" asks for already given: a test cannot answer the browser's question.
const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'tss-collector-'));
fs.cpSync(tool, copy, { recursive: true });
const man = JSON.parse(fs.readFileSync(path.join(copy, 'manifest.json'), 'utf8'));
man.host_permissions.push('<all_urls>');
delete man.optional_host_permissions;
fs.writeFileSync(path.join(copy, 'manifest.json'), JSON.stringify(man));
const mock = fs.readFileSync(path.join(here, 'mock-pass.html'), 'utf8');

/** A browser with these extensions, the collector started in `mode`, and a made-up TSS page open. */
async function start(ext, mode, body = mock, opts = {}) {
  const { ctx } = await launch({ ext, ...opts });
  await ctx.route('https://tss.ucsd.edu/**', (route) => {
    const url = route.request().url();
    if (/look\.css/.test(url)) return route.fulfill({ status: 200, contentType: 'text/css', body: '#styled { color: rgb(1, 2, 3); }' });
    if (/pic\.svg/.test(url)) return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="red"/></svg>' });
    return route.fulfill({ status: 200, contentType: 'text/html', body });
  });
  const workers = {};
  for (let i = 0; i < 40 && Object.keys(workers).length < ext.split(',').length; i++) {
    for (const w of ctx.serviceWorkers()) workers[/Collector/.test(await w.evaluate(() => chrome.runtime.getManifest().name)) ? 'tool' : 'ts'] = w;
    await new Promise((r) => { setTimeout(r, 200); });
  }
  const popup = await ctx.newPage();
  const errors = [];
  popup.on('pageerror', (e) => errors.push(e.message));
  await popup.goto(`chrome-extension://${new URL(workers.tool.url()).host}/page.html`);
  await popup.click(`#${mode}`);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('https://tss.ucsd.edu/fiori#YStudent-Overview');
  const pill = () => page.evaluate(() => document.getElementById('tsscol-root')?.shadowRoot.querySelector('.pill')?.textContent || '');
  const state = () => workers.tool.evaluate(async () => (await chrome.storage.local.get('collect')).collect || { entries: [], pics: [] });
  const until = async (ok) => { for (let i = 0; i < 60 && !ok(await state()); i++) await page.waitForTimeout(250); return state(); };
  /** Finishes from the pill's menu; gives the file, saved in a folder of its own. */
  const finish = async () => {
    await page.locator('.pill').click();
    await page.locator('.menu button', { hasText: 'Finish and get the file' }).click();
    const dl = page.waitForEvent('download');
    await page.locator('.menu button', { hasText: 'Download file' }).click();
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tss-collected-')), 'collected.txt');
    await (await dl).saveAs(file);
    return file;
  };
  return { ctx, workers, popup, page, pill, state, until, finish, errors };
}

// "Record what I do", beside TS+, with an enrollment through its hidden page.
async function recording() {
  const w = await start(`${extPath},${copy}`, 'record');
  await w.workers.ts.evaluate(() => chrome.storage.local.set({ passTimesAt: { at: Date.now(), ok: true }, passTimes: [{ term: '2026/2027 winter', name: 'Second Pass', opens: 1, closes: 4070908799000 }],
    passClasses: [{ key: '/Detail/EventPackage/SM/125/0/2026/3', hash: 'ZUSModule-display?TileType=MYMOD&/Detail/EventPackage/SM/125/0/2026/3/?', code: 'ABC-125', title: 'Example', grading: 'Letter Grade', term: '2026/2027 winter' }] }));
  await w.until((s) => s.pics.length >= 1);
  check('recording: the pill says so', /Recording/.test(await w.pill()), await w.pill());
  await w.page.evaluate(() => { const i = document.createElement('input'); i.id = 'secret-box'; document.body.prepend(i); });
  await w.page.locator('#secret-box').click();
  await w.page.keyboard.type('hunter2');
  await w.page.locator('.tssp-pass-go').click();
  await w.page.waitForFunction(() => document.querySelector('.tssp-pass-row').getAttribute('data-state') === 'enrolled', null, { timeout: 25000 }).catch(() => {});
  check('recording: TS+ still enrolls as before', (await w.page.locator('.tssp-pass-row').getAttribute('data-state')) === 'enrolled');
  await w.page.evaluate(() => {
    setTimeout(() => { throw new Error('made-up page error'); });
    const flash = document.createElement('div');
    flash.id = 'flicker';
    document.body.append(flash);
    setTimeout(() => flash.remove(), 120);
  });
  await w.page.waitForTimeout(400);
  await w.page.evaluate(() => { location.hash = '#YStudent-apptTimes'; });
  await w.page.waitForTimeout(2600);
  await w.page.reload();
  await w.page.waitForTimeout(2600);
  const saved = read(await w.finish());
  const t = saved.timeline;
  check('...taps, with what was tapped', /tap at \d+,\d+ \(mouse\) on button\.tssp-pass-go "Enroll"/.test(t), (t.match(/.*tap at.*/g) || []).slice(0, 3).join(' | '));
  check('...that you typed, never what', (t.match(/typed something in input#secret-box/g) || []).length === 7 && !/hunter2|typed something in.*[^\w]h$/.test(t) && !/key h /.test(t));
  check('...what flickered, and for how long', /went away: div#flicker \(was there for \d+ ms\)/.test(t), (t.match(/.*flicker.*/g) || []).join(' | '));
  check('...what TSS said in the hidden enrollment page', /toast \(hidden page\): Your (booking|enrollment) was successful\./.test(t), (t.match(/.*hidden page.*/g) || []).slice(0, 3).join(' | '));
  check('...errors, and address changes', /script error: [^\n]*made-up page error/.test(t) && /hashchange: #YStudent-apptTimes/.test(t));
  check('...across a reload, in order', /--- page left/.test(t) && (t.match(/--- page opened/g) || []).length >= 2 && t.split('\n').map((l) => l.slice(0, 12)).every((x, i, a) => !i || x >= a[i - 1]));
  check('...with pictures before and after a tap, or why there is none', saved.pictures.length >= 4 && saved.pictures.every((p) => p.jpeg[0] === 0xff && p.jpeg[1] === 0xd8) && /(^|\n)\S+ (picture \d+ \(before tap\)|no picture before tap: (looks the same as picture \d+|too soon))/.test(t) && saved.pictures.some((p) => /ms after tap/.test(p.why)), saved.pictures.map((p) => p.why).join(', '));
  check('finishing stops it', (await w.pill()) === '');
  const wrong = w.errors.filter((e) => !/made-up/.test(e));
  check('no errors of its own', !wrong.length, wrong.join());
  await w.ctx.close();
}

// "Save real pages" with TS+ on: it says to turn it off, and saves nothing.
async function inTheWay() {
  const w = await start(`${extPath},${copy}`, 'pages');
  await w.page.waitForTimeout(5000);
  check('real pages with TS+ on: it asks you to turn TS+ off, and saves nothing', /Turn TS\+ off/.test(await w.pill()) && !(await w.state()).entries.length, await w.pill());
  await w.ctx.close();
}

// "Save real pages": what comes back is the page as it was.
async function realPages() {
  const body = `<!DOCTYPE html><html><head><title>Example page</title><link rel="stylesheet" href="/look.css"><style id="filled"></style></head><body style="margin:0;font:16px Arial">
    <h1 id="styled">Example Studies</h1><img src="/pic.svg" id="pic"><input id="typed"><input type="checkbox" id="ticked"><select id="picked"><option>A</option><option>B</option></select><input type="password" id="pw">
    <div id="scroller" style="height:100px;overflow:auto"><div style="height:900px">long</div></div><canvas id="drawn" width="50" height="20"></canvas><div id="host"></div><div class="late"></div>
    <script>document.getElementById('filled').sheet.insertRule('.late { width: 77px; height: 5px }'); document.getElementById('typed').value = 'CSE-012'; document.getElementById('ticked').checked = true; document.getElementById('picked').value = 'B'; document.getElementById('pw').value = 'hunter2';
      document.getElementById('scroller').scrollTop = 300; const c = document.getElementById('drawn').getContext('2d'); c.fillStyle = 'rgb(0, 0, 255)'; c.fillRect(0, 0, 50, 20); document.getElementById('host').attachShadow({ mode: 'open' }).innerHTML = '<b>inside</b>'; window.ran = 1;</script></body></html>`;
  const w = await start(copy, 'pages', body);
  const st = await w.until((s) => s.entries.length >= 1);
  check('real pages: saved once settled, with a picture', st.entries.length === 1 && st.entries[0].real && Boolean(st.entries[0].shot), JSON.stringify(st.entries));
  await w.page.locator('.pill').click();
  const list = await w.page.evaluate(() => document.getElementById('tsscol-root').shadowRoot.querySelector('.list').textContent);
  check('...and its list says which pages are still to come', /\u2713 Home/.test(list) && /\u25cb My Courses/.test(list), list);
  if (shots) await w.page.screenshot({ path: path.join(shots, 'collector-pages.png') });
  await w.page.locator('.pill').click();
  const before = await w.page.screenshot();
  const file = await w.finish();
  const saved = read(file);
  const v = saved.views[0];
  check('...the file has the page, its style sheet and its picture, without scripts or passwords', v.html && !/<script/i.test(v.html) && !/hunter2/.test(v.html) && !/tsscol-root/.test(v.html) && saved.shared.size === 2, `${[...saved.shared.keys()]}`);
  await w.ctx.close();
  const again = await launch({ ext: tool });
  await serve(again.ctx, saved, v);
  const p = await again.ctx.newPage();
  await p.goto(v.data.url);
  await p.waitForTimeout(500);
  const got = await p.evaluate(() => {
    const q = (id) => document.getElementById(id);
    return { color: getComputedStyle(q('styled')).color, pic: q('pic').naturalWidth, typed: q('typed').value, ticked: q('ticked').checked, picked: q('picked').value, pw: q('pw').value, scroll: q('scroller').scrollTop, late: document.querySelector('.late').offsetWidth,
      drawn: [...q('drawn').getContext('2d').getImageData(5, 5, 1, 1).data].join(), inside: q('host').shadowRoot?.textContent, ran: window.ran || 0 };
  });
  check('...and opens again as it was', JSON.stringify(got) === JSON.stringify({ color: 'rgb(1, 2, 3)', pic: 40, typed: 'CSE-012', ticked: true, picked: 'B', pw: '', scroll: 300, late: 77, drawn: '0,0,255,255', inside: 'inside', ran: 0 }), JSON.stringify(got));
  const after = await p.screenshot();
  if (shots) { fs.writeFileSync(path.join(shots, 'real-before.png'), before); fs.writeFileSync(path.join(shots, 'real-after.png'), after); }
  await again.ctx.close();
}

// As it is delivered: no pictures until they are allowed, and nothing left behind.
async function asDelivered() {
  const w = await start(tool, 'pages');
  const st = await w.until((s) => s.entries.length >= 1);
  check('before pictures are allowed: the page is saved without one', Boolean(st.entries[0]) && st.entries[0].real && !st.entries[0].shot, JSON.stringify(st.entries[0]));
  await w.popup.bringToFront();
  check('...and the popup offers to allow them', await w.popup.locator('#allow').isVisible());
  await w.popup.click('#share');
  await w.popup.locator('#offer button', { hasText: 'Delete what is saved' }).click();
  await w.popup.waitForTimeout(500);
  const left = await w.workers.tool.evaluate(async () => Object.keys(await chrome.storage.local.get(null)));
  const now = await w.state();
  check('"Delete what is saved" leaves nothing behind', left.join() === 'collect' && !now.entries.length && !Object.keys(now.files).length && !w.errors.length, `${left} ${w.errors}`);
  await w.ctx.close();
}
await Promise.all([recording, inTheWay, realPages, asDelivered].map((run) => run().catch((e) => check(`${run.name} ran`, false, e.message.slice(0, 400)))));
done();
