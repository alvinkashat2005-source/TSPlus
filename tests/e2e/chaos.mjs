// Random use: pages, sizes, settings, TS+'s own buttons and search, keys, and SAP drawing things again. Then the page must
// look exactly like the same page freshly opened, be quiet, and have thrown nothing. Not part of run.mjs: how fast the
// computer is changes what happens, so it is for looking for trouble. The same seed makes the same choices.
// Usage: node tests/e2e/chaos.mjs [seed] [rounds]      EXT=<folder> tests another copy of the extension
import { launch } from './common.mjs';
const [seed0, rounds] = [Number(process.argv[2] || 1), Number(process.argv[3] || 5)];
let s = seed0 * 7919; const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; }; const pick = (a) => a[Math.floor(rnd() * a.length)];
const HASH = { pages: ['#YSchedule-view', '#YStudent-myAcademicHistory', '#ZTimetable-display', '#ZUSModule-display?TileType=MYMOD&/MyModules', '#YStudent-myHolds'], shell: ['#YStudent-Overview', '#YStudent-myHolds', '#YTEA-studentView'], fiori: ['#YStudent-Overview', '#YStudent-myHolds'] };
const SIZES = [[1280, 860], [384, 719], [640, 800], [641, 800], [900, 700], [1470, 773]];
const { ctx, sw, setSettings } = await launch({ ext: process.env.EXT || undefined });
const errors = []; const bad = [];
const watch = (p) => { p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => /\[TS\+\]/.test(m.text()) && errors.push(m.text())); };
const read = (p) => p.evaluate(() => {
  const out = {}; const seen = {};
  const path = (e) => { const a = []; for (; e && e !== document.documentElement; e = e.parentElement) a.unshift(e.id ? '#' + e.id : e.tagName.toLowerCase() + ':' + [...e.parentElement.children].filter((c) => c.tagName === e.tagName && !/tssp/.test(c.className) && !c.hasAttribute('data-tssp-copy')).indexOf(e)); return a.slice(-4).join('>'); };
  for (const e of document.querySelectorAll('*')) {
    if (e.closest('#tssplus-root, .tssp-ah-whatif, .tssp-me')) continue;
    const at = [...e.attributes].filter((a) => /^data-tssp/.test(a.name) && !/idx|prev-display|bad|data-tssp-section|tssp-spot|tssp-pic|tssp-me/.test(a.name)).map((a) => a.name + '=' + a.value.slice(0, 40)).sort(); const cls = [...e.classList].filter((c) => /^tssp-/.test(c) && !/keys|headwait|headhidden|wrongpage/.test(c));
    if (e === document.documentElement) { out.html = cls.sort().join(' ') + '|' + (e.getAttribute('style') || '').replace(/--tssp-head-h:[^;]*;?/, '').split(/;\s*/).filter((x) => x && !/pull: 0px/.test(x)).sort().join(';'); continue; }
    if (!at.length && !cls.length && !e.style.order) continue;
    let k = path(e); seen[k] = (seen[k] || 0) + 1; if (seen[k] > 1) k += '~' + seen[k];
    out[k] = [at.join(' '), cls.join('.'), 'o' + e.style.order, getComputedStyle(e).display, cls.length && e.children.length < 3 ? e.textContent.slice(0, 40) : ''].join(' ; ');
  }
  const pl = document.getElementById('tssp-planner'); if (pl) out.planner = pl.shadowRoot.textContent.replace(/.*\.tt-switch[^}]*}\s*[^}]*}/s, '').replace(/\s+/g, ' ').slice(-300);
  return out;
});
const quiet = (p) => p.evaluate(async () => { let n = 0; const what = {}; const o = new MutationObserver((l) => { for (const m of l) { if (m.target.closest?.('#tssplus-root') || (m.type === 'attributes' && m.oldValue === m.target.getAttribute(m.attributeName))) continue; n++; const k = `${m.type}:${m.attributeName || ''}:${m.target.id || m.target.className || m.target.nodeName}`; what[k] = (what[k] || 0) + 1; } }); o.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true, attributeOldValue: true }); await new Promise((r) => setTimeout(r, 900)); o.disconnect(); return { n, what: Object.entries(what).slice(0, 4) }; });
for (let round = 0; round < rounds; round++) {
  const site = pick(['pages', 'pages', 'shell', 'fiori']); const did = [];
  await sw.evaluate(() => chrome.storage.local.clear()); await sw.evaluate(() => TSSPlusSettings.agree()); await sw.evaluate(() => chrome.storage.local.set({ passTimesAt: { at: Date.now(), ok: true }, passClasses: [{ key: '/Detail/EventPackage/SM/125/0/2026/3', hash: 'ZUSModule-display?TileType=MYMOD&/Detail/EventPackage/SM/125/0/2026/3/?', code: 'ABC-125', title: 'E', grading: 'Letter Grade', term: '2026/2027 winter' }], passTimes: [{ term: '2026/2027 winter', name: 'P', opens: 1, closes: 4070908799000 }] })); await setSettings({ theme: 'default', textScale: 100, mainCampusMode: true, passEnroll: true });
  const p = await ctx.newPage(); watch(p); await p.setViewportSize({ width: 1280, height: 860 }); await p.goto(`https://tss.ucsd.edu/${site}${pick(HASH[site])}`); await p.waitForTimeout(300 + rnd() * 900);
  const acts = {
    async hash() { const h = pick(HASH[site]); did.push(h); await p.evaluate((x) => { location.hash = x; }, h); },
    async back() { did.push('back'); await p.evaluate(() => history.back()); },
    async size() { const z = pick(SIZES); did.push(z.join('x')); await p.setViewportSize({ width: z[0], height: z[1] }); },
    async set() { const o = pick([{ theme: 'sap_horizon_dark' }, { theme: 'default' }, { theme: 'sap_horizon_hcb' }, { theme: 'auto' }, { textScale: 125 }, { textScale: 90 }, { mainCampusMode: false }, { mainCampusMode: true }, { passEnroll: false }, { passEnroll: true }]); did.push(JSON.stringify(o)); await setSettings(o); },
    async palette() { did.push('palette'); await p.keyboard.press('Control+k'); await p.waitForTimeout(rnd() * 80); const q = pick(['', 'planner', 'report', 'settings', 'cse 12']); if (q) await p.keyboard.type(q); await p.keyboard.press(pick(['Enter', 'Escape', 'Control+k'])); },
    async mine() { const t = await p.evaluate((r) => { const all = [...document.querySelectorAll('button[class*=tssp-], .tssp-ah summary'), ...(document.getElementById('tssp-planner')?.shadowRoot.querySelectorAll('button:not([disabled])') || []), ...(document.getElementById('tssplus-root')?.shadowRoot.querySelectorAll('.panel button, .toast button') || [])].filter((b) => b.getClientRects().length && !/PDF|ics|Download|Reload|Share|^Enroll|Remove/i.test(b.textContent)); const b = all[Math.floor(r * all.length)]; if (!b) return ''; b.click(); return b.textContent.slice(0, 20) || b.className; }, rnd()); did.push('tap ' + t); },
    async key() { const k = pick(['Escape', 'Tab', 'Enter', 'ArrowDown']); did.push(k); await p.keyboard.press(k); },
    async wipe() { did.push('SAP redraws one'); await p.evaluate((r) => { const all = [...document.body.querySelectorAll('*')].filter((e) => !e.closest('#tssplus-root, #tssp-planner, [data-tssp-copy]') && !/tssp/.test(e.className) && [...e.attributes].some((a) => /^data-tssp/.test(a.name))); const e = all[Math.floor(r * all.length)]; if (!e) return; for (const a of [...e.attributes]) if (/^data-tssp/.test(a.name)) e.removeAttribute(a.name); e.style.removeProperty('display'); e.style.removeProperty('order'); }, rnd()); },
    async redraw() { did.push('SAP redraws children'); await p.evaluate((r) => { const all = [...document.body.querySelectorAll('[class^=tssp-], [class*=" tssp-"], [data-tssp-copy]')].filter((e) => !e.closest('#tssplus-root') && e.id !== 'tssp-planner' && !e.parentElement.closest('[class^=tssp-], [class*=" tssp-"]')); all[Math.floor(r * all.length)]?.remove(); }, rnd()); },
    async scroll() { await p.evaluate((r) => { for (const e of [document.scrollingElement, ...document.querySelectorAll('#ovp-scroll, .sapFDynamicPageContentWrapper')]) e.scrollTop = r * 600; }, rnd()); }
  };
  const names = ['hash', 'hash', 'back', 'size', 'size', 'set', 'palette', 'mine', 'mine', 'mine', 'key', 'wipe', 'redraw', 'scroll'].filter((n) => !process.env.SKIP?.split(',').includes(n));
  for (let i = 0; i < 14; i++) { await acts[pick(names)]().catch((e) => did.push('!' + e.message.slice(0, 60))); await p.waitForTimeout(pick([0, 20, 120, 300, 700])); }
  // The end: same size, same place, nothing open.
  const z = pick(SIZES); await p.setViewportSize({ width: z[0], height: z[1] }); if (!(await p.evaluate(() => location.pathname)).startsWith('/' + site)) { await p.close(); continue; }
  const h = pick(HASH[site]); await p.evaluate((x) => { location.hash = x; window.scrollTo(0, 0); for (const e of document.querySelectorAll('*')) if (e.scrollTop) e.scrollTop = 0; }, h);
  for (let i = 0; i < 3; i++) await p.evaluate(() => { const r = document.getElementById('tssplus-root')?.shadowRoot; r?.querySelector('.pal-scrim')?.click(); r?.querySelector('.panel-scrim')?.click(); });
  await p.waitForTimeout(1900); for (let i = 0; i < 6; i++) await acts.wipe(); await p.waitForTimeout(700); const q = await quiet(p); const a = await read(p);
  const f = await ctx.newPage(); watch(f); await f.setViewportSize({ width: z[0], height: z[1] }); await f.goto(`https://tss.ucsd.edu/${site}${h}`); await f.waitForTimeout(2600); const b = await read(f);
  const diff = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).map((k) => `${k}\n      used : ${a[k]}\n      fresh: ${b[k]}`);
  if (diff.length || q.n) bad.push(`--- seed ${seed0} round ${round} ${site}${h} ${z.join('x')}\n    ${did.join(' > ')}${q.n ? `\n    NOT QUIET ${JSON.stringify(q)}` : ''}\n    ${diff.length} differences${diff.slice(0, 5).map((d) => '\n    ' + d).join('')}`);
  await p.close(); await f.close();
}
console.log(`RESULT seed ${seed0}: ${rounds} rounds, ${bad.length} bad, errors: ${[...new Set(errors)].join(' | ') || 'none'}`); console.log(bad.join('\n')); await ctx.close();
process.exit(bad.length || errors.length ? 1 : 0);
