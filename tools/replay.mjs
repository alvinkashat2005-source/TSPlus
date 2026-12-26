// Opens the real pages of a collector file (tools/collector, "Save real pages") again, with or without TS+ on them.
// The file has someone's real information: keep it, and what this writes, out of the repository.
//
//   node tools/replay.mjs <collected.txt> <folder>            unpacks it there: pages, pictures, timeline, a list
//   node tools/replay.mjs <collected.txt> <folder> look       ...and takes pictures of each page: as TSS made it, with TS+, and with TS+ dark
//
// The pages are frozen: TSS's scripts are not in them. What TS+ asks UI5 about a page is answered from the file.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UI5 = 'https://ui5.sap.com';
const unpack = (b64) => zlib.gunzipSync(Buffer.from(b64, 'base64')).toString('utf8');

/** { views: [{ n, route, text, shot, html, data }], shared: Map(url -> { type, text }), timeline, pictures: [{ at, why, jpeg }], head } */
export function read(file) {
  const all = fs.readFileSync(file, 'utf8');
  const heads = [...all.matchAll(/^===== (View|Screenshot of view|Timeline|Picture|Real page of view|Page data of view|Shared) ?(.*) =====$/gm)];
  const out = { head: all.slice(0, heads.length ? heads[0].index : 0), views: [], shared: new Map(), timeline: '', pictures: [] };
  const view = (n) => out.views[n - 1] || (out.views[n - 1] = { n });
  heads.forEach((m, i) => {
    const body = all.slice(m.index + m[0].length + 1, i + 1 < heads.length ? heads[i + 1].index : all.length).trim();
    const [, kind, rest] = m;
    const n = parseInt(rest, 10);
    if (kind === 'View') Object.assign(view(n), { route: rest.replace(/^\d+ of \d+: /, ''), text: body });
    else if (kind === 'Screenshot of view') view(n).shot = Buffer.from(body.split(',')[1] || '', 'base64');
    else if (kind === 'Real page of view') view(n).html = unpack(body);
    else if (kind === 'Page data of view') view(n).data = body ? JSON.parse(unpack(body)) : null;
    else if (kind === 'Timeline') out.timeline = body;
    else if (kind === 'Picture') out.pictures.push({ at: n, why: rest.replace(/^\d+ \S+ /, ''), jpeg: Buffer.from(body.split(',')[1] || '', 'base64') });
    else {
      const [, type, url] = /^(\S+) (\S+) \(gzip\)$/.exec(rest);
      out.shared.set(url, { type, text: unpack(body) });
    }
  });
  return out;
}

/** In the page: what it was scrolled to and drew, and the answers TS+ gets from UI5 (after main-world.js's own, so these count). */
function revive(ui5) {
  // TS+ picks a theme: UI5 would swap its style sheets.
  let first = null;
  document.addEventListener('tssplus:theme', (e) => {
    const swap = () => {
      const links = [...document.querySelectorAll('link[id^="sap-ui-theme-"]')];
      first = first || new Map(links.map((l) => [l.id, l.href]));
      for (const l of links) l.href = e.detail === 'default' ? first.get(l.id) : `/resources/${l.id.slice(13).replace(/\./g, '/')}/themes/${e.detail}/library.css`;
      const html = document.documentElement;
      if (e.detail !== 'default') html.className = html.className.replace(/\bsapUiTheme-\S+/g, '').trim() + ` sapUiTheme-${e.detail}`;
    };
    if (document.body) swap();
    else document.addEventListener('DOMContentLoaded', swap, { once: true });
  });
  const say = (name, detail) => document.dispatchEvent(new CustomEvent(name, { detail: JSON.stringify(detail) }));
  if (ui5) {
    document.addEventListener('tssplus:read-classes', () => say('tssplus:classes', ui5.entries));
    document.addEventListener('tssplus:read-buttons', (e) => { const ids = JSON.parse(e.detail || '[]'); say('tssplus:buttons', Object.fromEntries(ids.filter((id) => ui5.buttons[id]).map((id) => [id, ui5.buttons[id]]))); });
    const courses = ui5.tables.filter(({ heads }) => ['course', 'grade', 'year', 'session'].every((x) => heads.some((k) => k.toLowerCase().replace(/^academic /, '') === x)));
    document.addEventListener('tssplus:read-courses', () => say('tssplus:courses', courses));
  }
  document.addEventListener('DOMContentLoaded', () => {
    for (const c of document.querySelectorAll('canvas[data-col-canvas]')) {
      const img = new Image();
      img.onload = () => c.getContext('2d').drawImage(img, 0, 0);
      img.src = c.getAttribute('data-col-canvas');
    }
    for (const el of document.querySelectorAll('[data-col-scroll]')) [el.scrollLeft, el.scrollTop] = el.getAttribute('data-col-scroll').split(',').map(Number);
  });
}

/** Answers everything the frozen page asks for. */
export async function serve(ctx, saved, view) {
  const at = view.data.url.split('#')[0];
  const version = (view.data.ui5 && view.data.ui5.version) || '1.120.30';
  const page = view.html.replace(/<head([^>]*)>/i, (m) => `${m}<script>(${revive})(${JSON.stringify(view.data.ui5).replace(/</g, '\\u003c')})</script>`);
  await ctx.route('https://tss.ucsd.edu/**', async (r) => {
    const url = r.request().url();
    if (url.split('#')[0] === at && r.request().resourceType() === 'document') return r.fulfill({ contentType: 'text/html; charset=utf-8', body: page });
    const f = saved.shared.get(url);
    if (f && f.type === 'css') return r.fulfill({ contentType: 'text/css', body: f.text });
    if (f) return r.fulfill({ contentType: /^data:([^;,]+)/.exec(f.text)[1], body: Buffer.from(f.text.split(',')[1], 'base64') });
    // SAP's own files (fonts, icons) are the same everywhere.
    const file = url.split('?')[0];
    const themed = /.*\/(sap\/(?:\w+\/)+?themes\/)([^/]+)\/(.+)$/.exec(file); // of UCSD's theme only the style sheets are its own
    const sap = themed ? themed[1] + (/^(sap_|base$)/.test(themed[2]) ? themed[2] : 'sap_horizon') + '/' + themed[3] : (/\/resources\/(?:~[^/]+~\/)?(sap\/.+)$/.exec(file) || [])[1];
    if (sap) return r.fetch({ url: `${UI5}/${version}/resources/${sap}` }).then((response) => r.fulfill({ response }), () => r.fulfill({ status: 404, body: '' }));
    return r.fulfill({ status: 404, body: '' });
  });
}

async function look(saved, dir) {
  const { launch } = await import('../tests/e2e/common.mjs');
  const views = saved.views.filter((v) => v && v.html && v.data);
  const size = (v) => ({ viewport: { width: v.data.width, height: v.data.height }, hasTouch: v.data.touch, deviceScaleFactor: 1, userAgent: v.data.agent,
    timezoneId: /^(420|480)$/.test(String(v.data.zone)) ? 'America/Los_Angeles' : `Etc/GMT${v.data.zone < 0 ? '-' : '+'}${Math.abs(Math.round(v.data.zone / 60))}` });
  const one = async (v, name, how) => {
    const { ctx, setSettings } = await launch({ ...size(v), ...(how.plain ? { ext: how.plain } : {}) });
    await serve(ctx, saved, v);
    if (how.theme) await setSettings({ theme: how.theme });
    const p = await ctx.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => /\[TS\+\]/.test(m.text()) && errors.push(m.text()));
    await p.goto(v.data.url);
    await p.waitForTimeout(3000);
    await p.screenshot({ path: path.join(dir, `${v.n}-${name}.png`) });
    if (errors.length) console.log(`view ${v.n} ${v.route} (${name}): ${[...new Set(errors)].join(' | ')}`);
    await ctx.close();
  };
  const plain = path.join(dir, 'no-tsplus');
  fs.mkdirSync(plain, { recursive: true });
  fs.writeFileSync(path.join(plain, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'nothing', version: '1', background: { service_worker: 'b.js' }, permissions: ['storage'] }));
  fs.writeFileSync(path.join(plain, 'b.js'), '');
  for (const v of views) await Promise.all([one(v, 'tss', { plain }), one(v, 'tsplus', {}), one(v, 'dark', { theme: 'sap_horizon_dark' })]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , file, dir, what] = process.argv;
  if (!file || !dir) {
    console.error('node tools/replay.mjs <collected.txt> <folder> [look]');
    process.exit(2);
  }
  if (!path.relative(root, path.resolve(dir)).startsWith('..')) {
    console.error('Pick a folder outside the repository: the file has someone\'s real information.');
    process.exit(2);
  }
  const saved = read(file);
  fs.mkdirSync(dir, { recursive: true });
  for (const v of saved.views) {
    fs.writeFileSync(path.join(dir, `v${v.n}.txt`), v.text || '');
    if (v.shot) fs.writeFileSync(path.join(dir, `${v.n}.jpg`), v.shot);
    if (v.html) fs.writeFileSync(path.join(dir, `${v.n}.html`), v.html);
    if (v.data) fs.writeFileSync(path.join(dir, `${v.n}.json`), JSON.stringify(v.data, null, 1));
  }
  for (const p of saved.pictures) fs.writeFileSync(path.join(dir, `pic-${p.at}.jpg`), p.jpeg);
  if (saved.timeline) fs.writeFileSync(path.join(dir, 'timeline.txt'), saved.timeline);
  console.log(saved.head);
  if (what === 'look') await look(saved, dir);
}
