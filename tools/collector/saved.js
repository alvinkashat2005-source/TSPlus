// What has been collected, in chrome.storage.local. "collect" holds the state; next to it:
//   text:<id> shot:<id> html:<id> data:<id>   a view's outline, picture, real page and what UI5 knew about it
//   file:<n>                                  a style sheet or picture the real pages share
//   rec:<time>:<n> pic:<time>                 the recording: pieces of the timeline, and its pictures
// Used by the TSS page (collector.js, recorder.js) and page.html.
(function () {
  const KEY = 'collect';
  const EMPTY = { on: false, mode: 'pages', startedAt: 0, full: false, entries: [], files: {}, pics: [], notes: 0 };
  const MAX_ENTRIES = 60;
  const MAX_VIEWS = 14e6; // letters of views, pages and files
  const MAX_PICS = 9e6; // ...and of the recording's pictures: past this the oldest go
  const local = chrome.storage.local;

  const state = async () => ({ ...EMPTY, ...(await local.get(KEY))[KEY] });
  // One change at a time: a view, a picture and a tap can come in together.
  let last = Promise.resolve();
  function change(patch) {
    last = last.catch(() => {}).then(async () => {
      const st = await state();
      await local.set({ [KEY]: { ...st, ...(typeof patch === 'function' ? await patch(st) : patch) } });
    });
    return last;
  }

  /**
   * Where a new view of `route` goes. A page can have a few states (empty, with results, with a dialog), so a route
   * keeps up to three views that differ in length by 15%; a new one replaces the one it most resembles.
   */
  function plan(entries, route, lines) {
    const same = entries.filter((e) => e.route === route);
    const diff = (e) => Math.abs(e.lines - lines) / Math.max(e.lines, lines, 1);
    const closest = [...same].sort((a, b) => diff(a) - diff(b))[0];
    if (closest && diff(closest) < 0.15) return closest;
    return same.length >= 3 ? [...same].sort((a, b) => a.time - b.time)[0] : null;
  }

  const viewBytes = (st) => st.entries.reduce((n, e) => n + e.bytes, 0) + Object.values(st.files).reduce((n, f) => n + f.bytes, 0);

  /** Saves a view: 'saved', 'updated', 'full' or 'off'. `own`: never in place of a similar one. `html`, `data`, `files[].pack`: packed. */
  async function add({ route, title, text, shot, own, html, data, files = [] }) {
    let done = 'off';
    await change(async (st) => {
      if (!st.on) return {};
      const lines = text.split('\n').length;
      const old = own ? null : plan(st.entries, route, lines);
      const bytes = text.length + (shot ? shot.data.length : 0) + (html || '').length + (data || '').length;
      const fresh = files.filter((f) => !st.files[f.url]);
      const total = viewBytes(st) - (old ? old.bytes : 0) + bytes + fresh.reduce((n, f) => n + f.pack.length, 0);
      if (total > MAX_VIEWS || (!old && st.entries.length >= MAX_ENTRIES)) {
        done = 'full';
        return { full: true };
      }
      const id = old ? old.id : Math.random().toString(36).slice(2, 10);
      const entry = { id, route, title, lines, bytes, time: Date.now(), shot: shot ? { w: shot.w, h: shot.h } : null, real: Boolean(html) };
      const put = { [`text:${id}`]: text };
      if (shot) put[`shot:${id}`] = shot.data;
      if (html) Object.assign(put, { [`html:${id}`]: html, [`data:${id}`]: data });
      const known = { ...st.files };
      for (const f of fresh) {
        const n = Object.keys(known).length + 1;
        known[f.url] = { n, type: f.type, bytes: f.pack.length };
        put[`file:${n}`] = f.pack;
      }
      await local.set(put);
      if (old) await local.remove([!shot && `shot:${id}`, !html && `html:${id}`, !html && `data:${id}`].filter(Boolean));
      done = old ? 'updated' : 'saved';
      return { files: known, entries: old ? st.entries.map((e) => (e.id === old.id ? entry : e)) : [...st.entries, entry] };
    });
    return done;
  }

  /** Adds a piece of the timeline: [{ at, what }]. */
  let piece = 0;
  async function note(items) {
    if (!items.length) return;
    await local.set({ [`rec:${items[0].at}:${String(++piece).padStart(5, '0')}`]: items });
    await change((st) => ({ notes: st.notes + items.length }));
  }

  /** Adds a picture to the recording; when there are too many, the oldest go. */
  async function picture({ at, why, data, w, h }) {
    await local.set({ [`pic:${at}`]: data });
    await change(async (st) => {
      const pics = [...st.pics, { at, why, w, h, bytes: data.length }];
      const gone = [];
      while (pics.length > 1 && pics.reduce((n, p) => n + p.bytes, 0) > MAX_PICS) gone.push(pics.shift());
      if (gone.length) await local.remove(gone.map((p) => `pic:${p.at}`));
      return { pics };
    });
  }

  async function clear() {
    const all = Object.keys(await local.get(null));
    await local.remove(all.filter((k) => k !== KEY));
    await change({ entries: [], files: {}, pics: [], notes: 0, full: false });
  }

  /** Everything saved as one text file: views oldest first, then the timeline, the pictures and the real pages. */
  async function combined() {
    const st = await state();
    const data = await local.get(null);
    const entries = [...st.entries].sort((a, b) => a.time - b.time);
    const shots = entries.filter((e) => data[`shot:${e.id}`]).length;
    const real = entries.filter((e) => data[`html:${e.id}`]).length;
    const pages = new Set(entries.map((e) => e.route)).size;
    const notes = Object.keys(data).filter((k) => k.startsWith('rec:')).flatMap((k) => data[k]).sort((a, b) => a.at - b.at);
    const when = (t) => `${new Date(t).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
    const clock = (t) => new Date(t).toISOString().slice(11, 23);
    const out = ['TS+ collected page snapshots (real page text)', `Collector ${chrome.runtime.getManifest().version}`,
      `Views: ${entries.length} from ${pages} pages${entries.length ? `, saved ${when(entries[0].time)} to ${when(entries[entries.length - 1].time)}` : ''}`,
      `Screenshots: ${shots} (at the end of the file, as JPEG data URLs)`, `Real pages: ${real}, with ${Object.keys(st.files).length} files they share`, `Recording: ${notes.length} lines, ${st.pics.length} pictures`, 'Index:',
      ...entries.map((e, i) => `  ${i + 1}. ${e.route}${e.title ? `  "${e.title}"` : ''}  ${e.lines} lines`), ''];
    entries.forEach((e, i) => out.push(`===== View ${i + 1} of ${entries.length}: ${e.route} =====`, data[`text:${e.id}`] || '(missing)', ''));
    entries.forEach((e, i) => {
      if (data[`shot:${e.id}`]) out.push(`===== Screenshot of view ${i + 1}: ${e.route} (${e.shot.w}x${e.shot.h}) =====`, data[`shot:${e.id}`], '');
    });
    if (notes.length) out.push('===== Timeline (UTC) =====', ...notes.map((n) => `${clock(n.at)} ${n.what}`), '');
    for (const p of st.pics) if (data[`pic:${p.at}`]) out.push(`===== Picture ${p.at} ${clock(p.at)} ${p.why} (${p.w}x${p.h}) =====`, data[`pic:${p.at}`], '');
    entries.forEach((e, i) => {
      if (data[`html:${e.id}`]) out.push(`===== Real page of view ${i + 1}: ${e.route} (gzip) =====`, data[`html:${e.id}`], `===== Page data of view ${i + 1} (gzip) =====`, data[`data:${e.id}`] || '', '');
    });
    for (const [url, f] of Object.entries(st.files)) if (data[`file:${f.n}`]) out.push(`===== Shared ${f.type} ${url} (gzip) =====`, data[`file:${f.n}`], '');
    return { text: out.join('\n'), count: entries.length, pages, shots, real, notes: notes.length, pics: st.pics.length };
  }

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) k.startsWith('on') ? el.addEventListener(k.slice(2), v) : el.setAttribute(k, v);
    el.append(...kids.flat().filter((k) => k != null && k !== false));
    return el;
  }

  /** Fills `box` with the finished file: share, download, clear. */
  async function offer(box) {
    const { text, count, pages, real, notes, pics } = await combined();
    const name = `tss-collected-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.txt`;
    const file = new File([text], name, { type: 'text/plain' });
    const said = h('p', { role: 'status' });
    const canShare = Boolean(navigator.canShare && navigator.canShare({ files: [file] }));
    const some = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
    box.replaceChildren(
      h('p', {}, `${[`${some(count, 'view')} from ${some(pages, 'page')}`, real ? some(real, 'real page') : '', notes ? `a recording with ${some(pics, 'picture')}` : ''].filter(Boolean).join(', ')}. ${(file.size / 1e6).toFixed(1)} MB. ` +
        'It has your real information (name, grades and so on): only share it with someone you trust.'),
      h('div', { class: 'row' },
        canShare && h('button', { class: 'main', onclick: () => navigator.share({ files: [file], title: name }).catch((e) => { if (e.name !== 'AbortError') said.textContent = 'Sharing failed. Try Download instead.'; }) }, 'Share'),
        h('button', { class: canShare ? '' : 'main', onclick: () => {
          const a = h('a', { href: URL.createObjectURL(file), download: name });
          document.body.append(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(a.href), 5000);
          said.textContent = `Saved ${name} to your downloads.`;
        } }, 'Download file'),
        h('button', { onclick: async () => { await clear(); said.textContent = 'Everything saved is deleted.'; } }, 'Delete what is saved')),
      said);
  }

  globalThis.TSSCollected = { KEY, EMPTY, state, change, add, note, picture, clear, combined, offer, h };
})();
