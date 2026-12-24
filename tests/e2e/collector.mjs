// The TSS Collector (tools/collector), a testing tool of its own, loaded beside TS+ and alone. Made-up pages only.
// Not part of run.mjs: node tests/e2e/collector.mjs [screenshotDir]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, here, extPath, shots, check, done } from './common.mjs';

const tool = path.join(extPath, 'tools/collector');
// A copy with the access that "Allow pictures" asks for already given: a test cannot answer the browser's question.
const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'tss-collector-'));
fs.cpSync(tool, copy, { recursive: true });
const man = JSON.parse(fs.readFileSync(path.join(copy, 'manifest.json'), 'utf8'));
man.host_permissions.push('<all_urls>');
delete man.optional_host_permissions;
fs.writeFileSync(path.join(copy, 'manifest.json'), JSON.stringify(man));
const mock = fs.readFileSync(path.join(here, 'mock-pass.html'), 'utf8');

async function start(ext) {
  const { ctx } = await launch({ ext });
  await ctx.route('https://tss.ucsd.edu/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: mock }));
  const workers = {};
  for (let i = 0; i < 20 && Object.keys(workers).length < ext.split(',').length; i++) {
    for (const w of ctx.serviceWorkers()) workers[/Collector/.test(await w.evaluate(() => chrome.runtime.getManifest().name)) ? 'tool' : 'ts'] = w;
    await new Promise((r) => { setTimeout(r, 200); });
  }
  const popup = await ctx.newPage();
  const errors = [];
  popup.on('pageerror', (e) => errors.push(e.message));
  await popup.goto(`chrome-extension://${new URL(workers.tool.url()).host}/page.html`);
  await popup.click('#toggle');
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('https://tss.ucsd.edu/fiori#Shell-home');
  const pill = () => page.evaluate(() => document.getElementById('tsscol-root')?.shadowRoot.querySelector('.pill')?.textContent || '');
  const views = () => workers.tool.evaluate(async () => ((await chrome.storage.local.get('collect')).collect || { entries: [] }).entries);
  const until = async (n) => { for (let i = 0; i < 60 && (await views()).length < n; i++) await page.waitForTimeout(250); return views(); };
  return { ctx, workers, popup, page, pill, views, until, errors };
}

// Beside TS+, with an enrollment through its hidden page.
{
  const w = await start(`${extPath},${copy}`);
  await w.workers.ts.evaluate(() => chrome.storage.local.set({ passTimesAt: { at: Date.now(), ok: true }, passTimes: [{ term: '2026/2027 winter', name: 'Second Pass', opens: 1, closes: 4070908799000 }],
    passClasses: [{ key: '/Detail/EventPackage/SM/125/0/2026/3', hash: 'ZUSModule-display?TileType=MYMOD&/Detail/EventPackage/SM/125/0/2026/3/?', code: 'ABC-125', title: 'Example', grading: 'Letter Grade', term: '2026/2027 winter' }] }));
  check('beside TS+: the page is saved once it settles, with a picture', (await w.until(1)).every((e) => e.shot && e.shot.w === 1280), JSON.stringify(await w.views()));
  await w.page.waitForTimeout(2000);
  check('the pill says how many are saved', /1 saved|Updated/.test(await w.pill()), await w.pill());
  await w.page.locator('.tssp-pass-go').click();
  await w.page.waitForFunction(() => document.querySelector('.tssp-pass-row').getAttribute('data-state') === 'enrolled', null, { timeout: 20000 }).catch(() => {});
  check('TS+ still enrolls as before', (await w.page.locator('.tssp-pass-row').getAttribute('data-state')) === 'enrolled');
  await w.page.evaluate(() => { setTimeout(() => { throw new Error('made-up page error'); }); }).catch(() => {});
  await w.page.evaluate(() => { location.hash = '#YStudent-apptTimes'; });
  await w.until(2);
  await w.page.locator('.pill').click();
  if (shots) await w.page.screenshot({ path: path.join(shots, 'collector.png') });
  await w.page.locator('.menu button', { hasText: 'Save this view now' }).click();
  check('"Save this view now" adds one', (await w.until(3)).length === 3, String((await w.views()).length));
  await w.page.waitForTimeout(800);
  await w.page.locator('.pill').click();
  await w.page.locator('.menu button', { hasText: 'Finish and get the file' }).click();
  const dl = w.page.waitForEvent('download');
  await w.page.locator('.menu button', { hasText: 'Download file' }).click();
  const text = fs.readFileSync(await (await dl).path(), 'utf8');
  check('the file has every view and picture', (text.match(/^===== View \d of 3: /gm) || []).length === 3 && (text.match(/^===== Screenshot of view \d: [^\n]+\ndata:image\/jpeg;base64,/gm) || []).length === 3, text.slice(0, 300));
  check('...real text, not blanked', /"Second Pass"/.test(text) && /TS\+ on this page: yes/.test(text));
  check('...what TSS said in the hidden enrollment page', /toast \(hidden page\): Your (booking|enrollment) was successful\./.test(text), (text.match(/.*hidden page.*/g) || []).slice(0, 4).join(' | '));
  check('...errors and address changes', /script error: [^\n]*made-up page error/.test(text) && /address changed: #Shell-home/.test(text));
  check('finishing stops collecting', (await w.pill()) === '');
  const wrong = w.errors.filter((e) => !/made-up/.test(e));
  check('no errors of its own', !wrong.length, wrong.join());
  await w.ctx.close();
}
// As it is delivered, without TS+: text only until pictures are allowed.
{
  const w = await start(tool);
  const [e] = await w.until(1);
  check('alone, before pictures are allowed: text is saved', Boolean(e) && !e.shot, JSON.stringify(e));
  check('...and the popup offers to allow them', await w.popup.locator('#allow').isVisible());
  await w.popup.bringToFront();
  await w.popup.click('#share');
  await w.popup.locator('#offer button', { hasText: 'Delete saved pages' }).click();
  await w.popup.waitForTimeout(400);
  const left = await w.workers.tool.evaluate(async () => Object.keys(await chrome.storage.local.get(null)));
  check('"Delete saved pages" leaves nothing behind', left.join() === 'collect' && !(await w.views()).length && !w.errors.length, `${left} ${w.errors}`);
  await w.ctx.close();
}
done();
