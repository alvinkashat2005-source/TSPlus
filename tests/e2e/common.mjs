// Shared by the Chromium tests: a browser with the extension loaded, mock TSS pages, and check().
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const Parse = require('../../src/shared/parse.js');
export const here = path.dirname(fileURLToPath(import.meta.url));
export const extPath = path.resolve(here, '../..');
export const shots = process.argv[2]; // folder for screenshots, if wanted
const mock = fs.readFileSync(path.join(here, 'mock-tss.html'), 'utf8');
const mockPages = fs.readFileSync(path.join(here, 'mock-pages.html'), 'utf8');
const mockShell = fs.readFileSync(path.join(here, 'mock-shell.html'), 'utf8');
export const serve = (route) => {
  const url = route.request().url();
  return route.fulfill({ status: 200, contentType: 'text/html', body: url.includes('/pages') ? mockPages : url.includes('/shell') ? mockShell : mock });
};
// RateMyProfessors is always on: a stand-in that knows nobody answers, so tests never reach the real site.
export const noRatings = (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { newSearch: { teachers: { edges: [] } } } }) });

/** Agrees to TS+ for a test that is not about that (welcome.mjs is), and closes the page that asks if it is open already. */
export async function agree(ctx) {
  if (!ctx.serviceWorkers().length) await ctx.waitForEvent('serviceworker');
  const on = (sw) => sw.evaluate(async () => {
    if (!globalThis.TSSPlusSettings) return; // the collector
    await TSSPlusSettings.agree();
    await new Promise((r) => { setTimeout(r, 250); }); // a page asked for just before that is there by now
    const tabs = await chrome.tabs.query({});
    const its = tabs.filter((t) => /\/welcome\.html$/.test(t.pendingUrl || t.url || ''));
    if (its.length < tabs.length) await chrome.tabs.remove(its.map((t) => t.id)); // the browser closes with its last tab
  });
  await Promise.all(ctx.serviceWorkers().map(on));
  ctx.on('serviceworker', (sw) => on(sw).catch(() => {}));
}

/** A browser with the extension, agreed to unless `fresh`. `ext`: another copy of it; the rest goes to Playwright. */
export async function launch({ ext = extPath, args = [], fresh = false, ...options } = {}) {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'tssp-')), {
    channel: 'chromium', headless: true, viewport: { width: 1280, height: 860 }, ...options,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, ...args]
  });
  await ctx.route('https://tss.ucsd.edu/**', serve);
  await ctx.route('https://www.ratemyprofessors.com/**', noRatings);
  // The notice about TSS's nightly downtime, as if dismissed: the tests are the same by day and by night.
  const { state } = Parse.maintenanceState(new Date());
  await ctx.addInitScript((s) => { try { sessionStorage.setItem('tssp-maint-dismissed', s); } catch (_) { /* a page without storage */ } }, state);
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  if (!fresh) await agree(ctx);
  const setSettings = (patch) => sw.evaluate(async (p) => {
    const cur = (await chrome.storage.sync.get('settings')).settings || {};
    await chrome.storage.sync.set({ settings: Object.assign(cur, p) });
  }, patch);
  return { ctx, sw, setSettings };
}

/** A copy of the extension with other times in one file ({ NAME_MS: 300 }), so a long wait can be tested in seconds. */
export function quicker(file, times) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tssp-quick-'));
  for (const part of ['manifest.json', 'src', 'icons']) fs.cpSync(path.join(extPath, part), path.join(dir, part), { recursive: true });
  let code = fs.readFileSync(path.join(dir, file), 'utf8');
  for (const [name, ms] of Object.entries(times)) {
    const re = new RegExp(`const ${name} = [^;]+;`);
    if (!re.test(code)) throw new Error(`${file} has no ${name}`);
    code = code.replace(re, `const ${name} = ${ms};`);
  }
  fs.writeFileSync(path.join(dir, file), code);
  return dir;
}

let failures = 0;
export const fail = () => { failures++; };
export const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
  if (!ok) failures++;
};
export function done() {
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
}
