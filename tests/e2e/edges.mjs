// Small bugs found by reading the whole code (0.22.3), each as it happened. Made-up pages and names only.
// Usage: node tests/e2e/edges.mjs
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { createRequire } from 'node:module';
import { launch, check, done, extPath } from './common.mjs';

const shadow = (p, sel) => p.evaluate((s) => Boolean(document.getElementById('tssplus-root')?.shadowRoot.querySelector(s)), sel);
const command = async (p, words) => {
  await p.keyboard.press('Control+k');
  await p.keyboard.type(words);
  await p.keyboard.press('Enter');
  await p.waitForTimeout(500);
};

const cases = {
  async darkToggle() {
    const { ctx, sw, setSettings } = await launch({ colorScheme: 'dark' });
    await setSettings({ theme: 'auto' });
    const p = await ctx.newPage();
    await p.goto('https://tss.ucsd.edu/fiori#YStudent-Overview');
    await p.waitForFunction(() => document.documentElement.classList.contains('tssp-dark'));
    const theme = () => sw.evaluate(async () => (await chrome.storage.sync.get('settings')).settings.theme);
    await command(p, 'toggle dark');
    const light = await p.evaluate(() => !document.documentElement.classList.contains('tssp-dark'));
    check('"Toggle dark mode" with "Match my system" on a dark computer makes TSS light, in UCSD\'s own look', light && (await theme()) === 'default', await theme());
    await command(p, 'toggle dark');
    check('...and dark again', (await theme()) === 'sap_horizon_dark', await theme());
    await command(p, 'report a layout');
    await p.keyboard.press('Control+k');
    await p.keyboard.press('Escape');
    const once = [await shadow(p, '.pal'), await shadow(p, '.panel')];
    await p.keyboard.press('Escape');
    check('Esc closes the search first, then the panel under it', once.join() === 'false,true' && !(await shadow(p, '.panel')), once.join());
    await ctx.close();
  },

  async ratings() {
    const { ctx } = await launch({});
    await ctx.unroute('https://www.ratemyprofessors.com/**');
    await ctx.route('https://www.ratemyprofessors.com/**', async (r) => {
      await new Promise((z) => { setTimeout(z, 1200); });
      await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { newSearch: { teachers: { edges: [] } } } }) });
    });
    const p = await ctx.newPage();
    await p.goto('https://tss.ucsd.edu/pages#YSchedule-view');
    await p.waitForFunction(() => document.documentElement.classList.contains('tssp-tables'));
    await p.evaluate(() => {
      const d = document.createElement('div');
      d.innerHTML = '<table class="sapMListTbl"><thead><tr><th>Section</th><th>Instructor</th></tr></thead><tbody><tr class="sapMListTblRow"><td>1</td><td id="two"><span class="sapMText" style="white-space:pre-line">Riley Stone\nJordan Quill</span></td></tr></tbody></table>' +
        '<input id="customer.schedule.soc.yucsdsoc::YUCSD_CON_MODULEList--fe::FilterBar::YUCSD_CON_MODULE::FilterField::Building-inner" class="building"><input id="x--courseField-inner" class="course">';
      document.body.prepend(d);
    });
    await p.waitForSelector('#two .tssp-rmp');
    const who = await p.evaluate(() => [...document.querySelectorAll('#two .tssp-rmp')].map((c) => c.dataset.q).join());
    check('two instructors on two lines get a rating each, not one for a mix of their names', who === 'riley stone,jordan quill', who);
    await p.evaluate(() => { const chip = document.querySelector('#two .tssp-rmp'); chip.click(); chip.click(); });
    await p.waitForTimeout(3200);
    check('a rating tapped twice while it loads opens, and stays open', await shadow(p, '.panel[data-panel="rmp"]'));
    await command(p, 'report a layout');
    const report = await p.evaluate(() => document.getElementById('tssplus-root').shadowRoot.querySelector('pre')?.textContent || '');
    check('"Report a layout problem" with an instructor\'s ratings open leaves out the name', /TS\+ panel open/.test(report) && !/Riley|Stone/.test(report), (report.match(/TS\+ panel open.*/) || ['no report'])[0]);
    await p.keyboard.press('Escape');
    await p.locator('input.building').fill('CENTR 115');
    await p.locator('input.building').press('Enter');
    await p.locator('input.course').fill('abc 12');
    await p.locator('input.course').press('Enter');
    const typed = [await p.locator('input.building').inputValue(), await p.locator('input.course').inputValue()];
    check('a building typed into a filter stays as typed; a course code is still put in TSS\'s format', typed.join() === 'CENTR 115,ABC-012', typed.join());
    await ctx.close();
  },

  async topBar() {
    const { ctx } = await launch({ viewport: { width: 384, height: 719 }, hasTouch: true });
    const p = await ctx.newPage();
    await p.goto('https://tss.ucsd.edu/shell#YStudent-myHolds');
    await p.waitForFunction(() => document.documentElement.classList.contains('tssp-autohead'));
    const r = await p.evaluate(async () => {
      const wait = (ms) => new Promise((z) => { setTimeout(z, ms); });
      const box = document.createElement('div');
      box.style.cssText = 'height:640px;overflow:auto';
      box.innerHTML = '<div style="height:4000px"></div>';
      document.getElementById('viewPortContainer').replaceChildren(box);
      await wait(600);
      const hidden = () => document.documentElement.classList.contains('tssp-headhidden');
      for (const y of [30, 80, 140, 200]) { box.scrollTop = y; await wait(20); }
      const down = hidden();
      for (const y of [120, 40, 0]) { box.scrollTop = y; await wait(20); }
      await wait(700);
      return { down, back: hidden() };
    });
    check('phone: the top bar comes back after a quick flick down and up again', r.down && !r.back, JSON.stringify(r));
    await ctx.close();
  },

  async lists() {
    const { ctx, sw } = await launch({});
    const p = await ctx.newPage();
    await p.goto('https://tss.ucsd.edu/pages#ZUSModule-display?TileType=MYMOD&/MyModules');
    await p.waitForFunction(() => document.documentElement.classList.contains('tssp-tables'));
    await p.evaluate(() => {
      const li = (t, c) => `<li class="sapMLIB sapMObjLItem"><div class="sapMObjLTitle">${t}</div><div class="sapMObjectAttributeDiv">${c} (P-001-001)</div><div class="sapMObjectAttributeDiv">Winter Quarter 2026/2027</div><span class="sapMObjStatusText">Enrolled</span></li>`;
      document.body.innerHTML = `<div class="sapMSF"><input type="search" id="q"></div><ul id="x-mymodList-listUl">${li('One', 'ABC-101')}${li('Two', 'ABC-102')}${li('Three', 'ABC-103')}</ul>`;
    });
    const kept = () => sw.evaluate(async () => ((await chrome.storage.local.get('planner')).planner?.enrolled?.list || []).map((e) => e.code).join());
    await p.waitForTimeout(1500);
    const before = await kept();
    await p.evaluate(() => { document.getElementById('q').value = 'One'; document.querySelectorAll('li').forEach((l, i) => i && l.remove()); });
    await p.waitForTimeout(1500);
    check('searching My Courses does not make the planner forget the other classes', before === 'ABC 101,ABC 102,ABC 103' && (await kept()) === before, await kept());
    // Schedule of Classes: a course's only detail is its title, without a label; add a column and the labels are needed.
    const label = await p.evaluate(async () => {
      const row = (h, v) => `<div class="sapMListTblSubCntRow"><div class="sapMListTblSubCntHdr">${h}:</div><div class="sapMListTblSubCntVal">${v}</div></div>`;
      document.body.innerHTML = `<table class="sapMListTbl" id="z::YUCSD_CON_MODULEList-t"><tbody><tr><td><div class="sapMListTblSubCnt" id="cnt">${row('Title', 'Example')}</div></td></tr></tbody></table>`;
      const wait = () => new Promise((z) => { setTimeout(z, 500); });
      await wait();
      const alone = getComputedStyle(document.querySelector('#cnt .sapMListTblSubCntHdr')).display;
      document.getElementById('cnt').insertAdjacentHTML('beforeend', row('Credits', '4.00'));
      await wait();
      return [alone, getComputedStyle(document.querySelectorAll('#cnt .sapMListTblSubCntHdr')[1]).display === 'none' ? 'hidden' : 'shown'].join();
    });
    check('Schedule of Classes: a second detail under a course keeps its label', label === 'none,shown', label);
    await ctx.close();
  },

  async transcript() {
    const { ctx } = await launch({ viewport: { width: 412, height: 915 }, hasTouch: true });
    const p = await ctx.newPage();
    await p.goto('https://tss.ucsd.edu/pages#YStudent-myAcademicHistory');
    await p.waitForSelector('[data-tssp-ah="terms"]');
    const pdf = async () => {
      const dl = p.waitForEvent('download');
      await p.locator('[data-tssp-ah="terms"] .tssp-ah-btn').click();
      return fs.readFileSync(await (await dl).path(), 'latin1');
    };
    const degree = await pdf();
    await p.evaluate(() => { document.querySelector('.sapMITBSelected :is(.sapMITHTextContent, .sapMITBText)').textContent = 'Non-Degree'; });
    await p.waitForFunction(() => /Non-Degree/.test(document.querySelector('.tssp-ah-label').textContent));
    const other = await pdf();
    check('the transcript lists transfer credit only for the record it counts in', /\(Transfer Credit\)/.test(degree) && /Non-Degree/.test(other) && !/transfer credit/i.test(other));
    await ctx.close();
  },

  /** maintenance.js itself, with a stand-in page and clock: the next night cannot be waited for. */
  async banner() {
    const P = createRequire(import.meta.url)(path.join(extPath, 'src/shared/parse.js'));
    const kept = {};
    let now = 0;
    let feature = null;
    let shown = null;
    let dismiss = null;
    class Clock extends Date { constructor(...a) { if (a.length) super(...a); else super(now); } }
    const root = { querySelector: () => shown && { remove() { shown = null; } }, append(el) { shown = el; } };
    vm.runInNewContext(fs.readFileSync(path.join(extPath, 'src/content/features/maintenance.js'), 'utf8'), {
      TSSPlus: { register: (f) => { feature = f; } }, Date: Clock, Math, setInterval: () => 0, clearInterval() {},
      sessionStorage: { getItem: (k) => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; }, removeItem: (k) => { delete kept[k]; } }
    });
    const h = (tag, attrs) => { if (attrs.onclick) dismiss = attrs.onclick; return {}; };
    const at = (iso) => {
      now = Date.parse(iso);
      if (feature.ctx) feature.render();
      else feature.start({ h, parse: P, ui: () => root, onReady: (f) => f() });
      return Boolean(shown);
    };
    const nights = [at('2027-01-12T07:30:00Z')];
    dismiss();
    nights.push(Boolean(shown), at('2027-01-12T20:00:00Z'), at('2027-01-13T07:30:00Z'));
    check('the downtime notice, dismissed one night, is back the next', nights.join() === 'true,false,false,true', nights.join());
  }
};
await Promise.all(Object.entries(cases).map(([name, run]) => run().catch((e) => check(`${name} ran`, false, e.message.slice(0, 300)))));
done();
