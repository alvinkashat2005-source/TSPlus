// The TEA request form and list on a phone, against a mock shaped like the real page.
// Usage: node tests/e2e/tea.mjs [screenshotDir]
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

import { agree } from './common.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const extPath = path.resolve(here, '../..');
const mock = fs.readFileSync(path.join(here, 'mock-tea.html'), 'utf8');
const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'tssp-tea-')), {
  channel: 'chromium', headless: true, viewport: { width: 384, height: 719 }, hasTouch: true,
  args: [`--disable-extensions-except=${extPath}`, `--load-extension=${extPath}`]
});
await agree(ctx);
await ctx.route('https://www.ratemyprofessors.com/**', (route) => route.abort());
await ctx.route('https://tss.ucsd.edu/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: mock }));
let failures = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
  if (!ok) failures++;
};
let [sw] = ctx.serviceWorkers();
if (!sw) sw = await ctx.waitForEvent('serviceworker');
const page = await ctx.newPage();
page.on('pageerror', (e) => { console.log('pageerror', e.message); failures++; });
await page.goto('https://tss.ucsd.edu/fiori#YTEA-studentView&/Create');
await page.waitForFunction(() => document.documentElement.classList.contains('tssp-phonefit'));
await page.waitForTimeout(1800);

const read = () => page.evaluate(() => {
  const box = (el) => el.getBoundingClientRect();
  const w = (id) => Math.round(box(document.getElementById(id)).width);
  const pop = [...document.querySelectorAll('#pop > *')];
  return {
    tree: document.querySelectorAll('#tree[data-tssp-grid], #tree [data-tssp-tile]').length,
    treeLines: new Set([...document.querySelectorAll('#tree > li')].map((li) => Math.round(box(li).top))).size,
    grade: w('grade'), year: w('year'), term: w('term'), answer: w('answer'),
    file: Math.round(box(document.querySelector('#files th')).width), files: w('files'), filesRoom: document.getElementById('files').parentElement.clientWidth - 32,
    next: getComputedStyle(document.getElementById('next')).position,
    left: pop.every((r) => [...r.querySelectorAll('bdi, .sapMText')].every((t) => !t.textContent || Math.abs(box(t).left - box(r).left) < 2)),
    cut: pop.some((r) => r.scrollWidth > r.clientWidth + 1)
  };
});
const on = await read();
const o = JSON.stringify(on);
check('Course Restrictions stays a list, one per line', on.tree === 0 && on.treeLines === 3, o);
check('a field alone on its line fills it', on.grade > 270, o);
check('two fields on a line share it', Math.abs(on.year - on.term) < 3 && on.year > 140, o);
check('answers use the width of the screen', on.answer > 250, o);
check('File Name is wide enough to read, and the table still fits', on.file > 80 && on.files <= on.filesRoom, o);
check('the next-step button sits in its step, not over it', on.next === 'static', o);
check('request list details line up on the left and none is cut off', on.left && !on.cut, o);
const approved = await page.evaluate(() => {
  const r = (s) => document.querySelector(s).getBoundingClientRect();
  return { button: r('#toEnroll').width, cell: document.getElementById('toEnroll').parentElement.clientWidth, table: r('#approved').width, under: r('#toEnroll').top >= r('#teacher').bottom - 1,
    lined: Math.abs(r('#approved th:nth-child(3)').left - r('#teacher').left) < 2 };
});
check('approved sections: "Go to Enrollment" is whole, on a line of its own, and the headings still line up', approved.button <= approved.cell && approved.button > approved.table - 40 && approved.under && approved.lined, JSON.stringify(approved));
if (process.argv[2]) await page.screenshot({ path: path.join(process.argv[2], 'tea.png'), fullPage: true });

// The same form on a computer: fields one width, two on a line sharing it, answers across.
await page.setViewportSize({ width: 1280, height: 800 });
await page.waitForTimeout(500);
const wide = await read();
check('computer: fields are one width, and two on a line share it', wide.grade === 520 && Math.abs(wide.year - wide.term) < 3 && wide.year > 220, JSON.stringify(wide));
check('computer: answers use the width of the form', wide.answer > 700, JSON.stringify(wide));
await ctx.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
