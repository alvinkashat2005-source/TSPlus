// What has been collected, in chrome.storage.local: { on, startedAt, full, entries } under "collect", each view's
// text under "text:<id>" and picture under "shot:<id>". Used by the TSS page (collector.js) and page.html.
(function () {
  const KEY = 'collect';
  const EMPTY = { on: false, startedAt: 0, full: false, entries: [] };
  const MAX_ENTRIES = 60;
  const MAX_BYTES = 9e6; // text and pictures; Chrome allows extensions 10 MB
  const local = chrome.storage.local;

  const state = async () => (await local.get(KEY))[KEY] || EMPTY;
  const change = async (patch) => local.set({ [KEY]: { ...(await state()), ...patch } });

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

  /** Saves a view: 'saved', 'updated', 'full' or 'off'. `own`: never in place of a similar one. */
  async function add({ route, title, text, shot, own }) {
    const st = await state();
    if (!st.on) return 'off';
    const lines = text.split('\n').length;
    const old = own ? null : plan(st.entries, route, lines);
    const bytes = text.length + (shot ? shot.data.length : 0);
    const total = st.entries.reduce((n, e) => n + e.bytes, 0) - (old ? old.bytes : 0) + bytes;
    if (total > MAX_BYTES || (!old && st.entries.length >= MAX_ENTRIES)) {
      await change({ full: true });
      return 'full';
    }
    const id = old ? old.id : Math.random().toString(36).slice(2, 10);
    const entry = { id, route, title, lines, bytes, time: Date.now(), shot: shot ? { w: shot.w, h: shot.h } : null };
    await local.set({ [`text:${id}`]: text, ...(shot ? { [`shot:${id}`]: shot.data } : {}) });
    if (!shot && old && old.shot) await local.remove(`shot:${id}`);
    await change({ entries: old ? st.entries.map((e) => (e === old ? entry : e)) : [...st.entries, entry] });
    return old ? 'updated' : 'saved';
  }

  async function clear() {
    const { entries } = await state();
    await local.remove(entries.flatMap((e) => [`text:${e.id}`, `shot:${e.id}`]));
    await change({ entries: [], full: false });
  }

  /** Every saved view as one text file, oldest first, pictures at the end. */
  async function combined() {
    const entries = [...(await state()).entries].sort((a, b) => a.time - b.time);
    const data = await local.get(entries.flatMap((e) => [`text:${e.id}`, `shot:${e.id}`]));
    const shots = entries.filter((e) => data[`shot:${e.id}`]).length;
    const pages = new Set(entries.map((e) => e.route)).size;
    const when = (t) => `${new Date(t).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
    const out = ['TS+ collected page snapshots (real page text)', `Collector ${chrome.runtime.getManifest().version}`,
      `Views: ${entries.length} from ${pages} pages${entries.length ? `, saved ${when(entries[0].time)} to ${when(entries[entries.length - 1].time)}` : ''}`,
      `Screenshots: ${shots} (at the end of the file, as JPEG data URLs)`, 'Index:',
      ...entries.map((e, i) => `  ${i + 1}. ${e.route}${e.title ? `  "${e.title}"` : ''}  ${e.lines} lines`), ''];
    entries.forEach((e, i) => out.push(`===== View ${i + 1} of ${entries.length}: ${e.route} =====`, data[`text:${e.id}`] || '(missing)', ''));
    entries.forEach((e, i) => {
      if (data[`shot:${e.id}`]) out.push(`===== Screenshot of view ${i + 1}: ${e.route} (${e.shot.w}x${e.shot.h}) =====`, data[`shot:${e.id}`], '');
    });
    return { text: out.join('\n'), count: entries.length, pages, shots };
  }

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) k.startsWith('on') ? el.addEventListener(k.slice(2), v) : el.setAttribute(k, v);
    el.append(...kids.flat().filter((k) => k != null && k !== false));
    return el;
  }

  /** Fills `box` with the finished file: share, download, clear. */
  async function offer(box) {
    const { text, count, pages, shots } = await combined();
    const name = `tss-collected-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.txt`;
    const file = new File([text], name, { type: 'text/plain' });
    const said = h('p', { role: 'status' });
    const canShare = Boolean(navigator.canShare && navigator.canShare({ files: [file] }));
    box.replaceChildren(
      h('p', {}, `${count} view${count === 1 ? '' : 's'} from ${pages} page${pages === 1 ? '' : 's'}, ${shots} with a picture. The file has the real text of those pages (your name, grades and so on): only share it with someone you trust.`),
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
        h('button', { onclick: async () => { await clear(); said.textContent = 'Saved pages deleted.'; } }, 'Delete saved pages')),
      said);
  }

  globalThis.TSSCollected = { KEY, EMPTY, state, change, add, clear, combined, offer, h };
})();
