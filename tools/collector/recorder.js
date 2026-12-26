// "Record what I do": a timeline of taps, keys (never what you type), scrolling, page changes, requests, errors and what
// changed on the page, with pictures around each tap. It only looks: it presses nothing.
(function () {
  const S = globalThis.TSSCollected;
  const FLUSH_MS = 2000;
  const PIC_GAP_MS = 600; // Chrome allows two pictures a second
  const AFTER_MS = [350, 1500]; // after a tap: what it did at once, and where it led
  const BUSY_PIC_MS = 3000; // a big change without a tap gets one picture this often
  const BIG = 25; // elements at once
  const BRIEF_MS = 1500; // something shown for less than this may be a flicker

  let on = false;
  let hooks = null;
  let items = [];
  let flushTimer = 0;
  let lastPic = 0;
  let lastData = '';
  let lastSaved = 0; // the time of the last picture kept
  let picTimers = [];
  let queue = Promise.resolve();
  const seen = new Set(); // lines of the page's own log already noted
  const born = new WeakMap();

  const push = (what, at = Date.now()) => { if (on) items.push({ at, what }); };

  /** An element in a few words: what it is, and what it says when it is something you press. */
  function name(el) {
    if (!el || el.nodeType !== 1) return el === document ? 'the page' : el === window ? 'the window' : 'nothing';
    const cls = [...el.classList].filter((c) => !/^sapUi(Selectable|Body)|^sapMFocusable$/.test(c)).slice(0, 4);
    const press = el.closest('button, a, [role=button], [role=tab], [role=option], [role=menuitem], li, summary, label');
    const says = press ? (press.getAttribute('aria-label') || press.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60) : '';
    return `${el.localName}${el.id ? `#${el.id.slice(-70)}` : ''}${cls.length ? `.${cls.join('.')}` : ''}${says ? ` "${says}"` : ''}`;
  }
  /** Who an event is for, also inside TS+'s own parts. */
  function target(e) {
    const el = e.composedPath ? e.composedPath()[0] : e.target;
    const host = el && el.getRootNode && el.getRootNode().host;
    return `${host ? `[in ${host.id || host.localName}] ` : ''}${name(el)}`;
  }
  const mine = (e) => e.composedPath && e.composedPath().some((x) => x.id === 'tsscol-root');

  /** Shrinks a picture and saves it, unless nothing changed since the last. */
  async function snap(why) {
    if (!on || document.hidden) return;
    if (Date.now() - lastPic < PIC_GAP_MS) return void push(`no picture ${why}: too soon after the last`);
    lastPic = Date.now();
    const at = lastPic;
    const got = await chrome.runtime.sendMessage({ type: 'capture', quality: 60 }).catch(() => null);
    if (!got || !got.data) return void push(`no picture ${why}: ${(got && got.error) || 'the browser gave none'}`, at);
    if (got.data === lastData) return void push(`no picture ${why}: looks the same as picture ${lastSaved}`, at);
    lastData = got.data;
    lastSaved = at;
    const img = new Image();
    img.src = got.data;
    await img.decode();
    const srcH = Math.min(img.naturalHeight, Math.round(img.naturalWidth * innerHeight / innerWidth));
    const scale = Math.min(1, (innerWidth > 640 ? 1000 : 420) / img.naturalWidth);
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(srcH * scale);
    c.getContext('2d').drawImage(img, 0, 0, img.naturalWidth, srcH, 0, 0, c.width, c.height);
    push(`picture ${at} (${why})`, at);
    queue = queue.then(() => S.picture({ at, why, data: c.toDataURL('image/jpeg', 0.5), w: c.width, h: c.height })).catch(() => {});
  }
  function around(why) {
    snap(`before ${why}`);
    picTimers.forEach(clearTimeout);
    picTimers = AFTER_MS.map((ms) => setTimeout(() => snap(`${ms} ms after ${why}`), ms));
  }

  /** What the page's own script noted since the last time: errors, requests, notes, dialogs, addresses. */
  function pageLog() {
    const log = globalThis.TSSSnapshot.ask('tsscol:read', 'tsscol:log');
    if (!log) return;
    for (const e of [...log.errors, ...log.nav, ...log.said, ...(log.net || [])]) {
      const line = `${e.kind}: ${e.msg}${e.where ? ` | ${String(e.where).replace(/\s*\n\s*/g, ' | ').slice(0, 400)}` : ''}`;
      const key = `${e.at} ${line}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (hooks && e.at >= hooks.since) push(line, e.at);
    }
  }

  function flush() {
    if (!hooks) return;
    pageLog();
    const now = items;
    items = [];
    if (now.length) queue = queue.then(() => S.note(now)).catch(() => {});
  }

  /** What changed, in one line for everything that changed together. */
  function changes(records) {
    const added = [];
    const removed = [];
    const attrs = new Map();
    let count = 0;
    for (const r of records) {
      if (r.target.id === 'tsscol-root') continue;
      if (r.type === 'attributes') {
        const now = r.target.getAttribute(r.attributeName);
        if (now === r.oldValue) continue;
        const k = `${r.attributeName} of ${name(r.target)}`;
        attrs.set(k, { from: attrs.has(k) ? attrs.get(k).from : r.oldValue, to: now });
        continue;
      }
      for (const n of r.addedNodes) {
        if (n.nodeType !== 1 || n.id === 'tsscol-root') continue;
        count += 1 + n.querySelectorAll('*').length;
        born.set(n, Date.now());
        added.push(name(n));
      }
      for (const n of r.removedNodes) {
        if (n.nodeType !== 1) continue;
        const lived = born.has(n) && !n.isConnected ? Date.now() - born.get(n) : 0;
        removed.push(name(n) + (lived && lived < BRIEF_MS ? ` (was there for ${lived} ms)` : ''));
      }
    }
    const few = (list) => `${list.slice(0, 5).join('; ')}${list.length > 5 ? `; and ${list.length - 5} more` : ''}`;
    if (added.length) push(`appeared (${count} elements): ${few(added)}`);
    if (removed.length) push(`went away: ${few(removed)}`);
    const short = (v) => (v === null ? 'none' : `"${String(v).slice(0, 90)}"`);
    const told = [...attrs].filter(([, v]) => v.from !== v.to);
    if (told.length) push(`changed: ${few(told.map(([k, v]) => `${k} from ${short(v.from)} to ${short(v.to)}`))}`);
    if (count >= BIG && Date.now() - lastPic > BUSY_PIC_MS) setTimeout(() => snap('the page changed'), 250);
  }

  function start() {
    if (hooks) return;
    on = true;
    hooks = { since: Date.now(), undo: [] };
    const listen = (to, types, fn) => types.forEach((t) => {
      const run = (e) => { if (!mine(e)) fn(e); };
      to.addEventListener(t, run, { capture: true, passive: true });
      hooks.undo.push(() => to.removeEventListener(t, run, { capture: true }));
    });
    push(`--- page opened: ${location.href} | ${innerWidth}x${innerHeight} | TS+ ${document.getElementById('tssplus-root') ? 'on' : 'not seen yet'} | ${navigator.userAgent}`);
    listen(window, ['pointerdown'], (e) => {
      if (!e.isTrusted) return;
      push(`tap at ${Math.round(e.clientX)},${Math.round(e.clientY)} (${e.pointerType}${e.button ? `, button ${e.button}` : ''}) on ${target(e)}`);
      around('tap');
    });
    listen(window, ['pointerup', 'pointercancel', 'click', 'contextmenu'], (e) => push(`${e.type}${e.isTrusted ? '' : ' (by a script)'} on ${target(e)}`));
    // Letters and numbers are never noted, only that something was typed.
    listen(window, ['keydown'], (e) => {
      const plain = e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
      push(plain ? `typed something in ${target(e).replace(/ ".*"$/, '')}` : `key ${e.ctrlKey ? 'Ctrl+' : ''}${e.metaKey ? 'Cmd+' : ''}${e.altKey ? 'Alt+' : ''}${e.shiftKey ? 'Shift+' : ''}${e.key} in ${target(e)}`);
      if (/^(Enter|Escape)$/.test(e.key) || e.ctrlKey || e.metaKey) around(`key ${e.key}`);
    });
    listen(document, ['focusin'], (e) => push(`keyboard now in ${target(e)}`));
    let scrolls = new Map();
    listen(document, ['scroll'], (e) => {
      const el = e.target === document ? document.scrollingElement : e.target;
      if (!el) return;
      clearTimeout(scrolls.get(el));
      scrolls.set(el, setTimeout(() => { scrolls.delete(el); push(`scrolled ${name(el).replace(/ ".*"$/, '')} to ${Math.round(el.scrollTop)} of ${el.scrollHeight - el.clientHeight}`); }, 250));
    });
    listen(window, ['hashchange', 'popstate', 'online', 'offline', 'blur', 'focus'], (e) => {
      if (e.target !== window) return;
      push(`${e.type}${/hash|pop/.test(e.type) ? `: ${location.hash.slice(0, 200)}` : ''}`);
      if (e.type === 'hashchange') around('address change');
    });
    listen(window, ['resize'], () => push(`window is now ${innerWidth}x${innerHeight}`));
    listen(document, ['visibilitychange'], () => { push(`tab ${document.hidden ? 'hidden' : 'in front'}`); if (document.hidden) flush(); });
    listen(window, ['pagehide'], () => { push('--- page left'); flush(); });
    const seer = new MutationObserver(changes);
    seer.observe(document, { subtree: true, childList: true, attributes: true, attributeOldValue: true, attributeFilter: ['class', 'hidden', 'disabled', 'aria-expanded', 'aria-selected', 'aria-busy', 'data-tssp-hide', 'data-tssp-term'] }); // data-tssp-term: how filling in the quarter went (main-world.js)
    hooks.undo.push(() => seer.disconnect());
    try { // Chrome: things that jumped, and moments the page was frozen
      const jumps = new PerformanceObserver((list) => list.getEntries().forEach((e) => {
        if (e.entryType === 'longtask') push(`page frozen for ${Math.round(e.duration)} ms`, Math.round(performance.timeOrigin + e.startTime));
        else if (e.value > 0.02) push(`jumped (${e.value.toFixed(2)}${e.hadRecentInput ? ', after a tap' : ''}): ${(e.sources || []).slice(0, 3).map((x) => name(x.node)).join('; ')}`, Math.round(performance.timeOrigin + e.startTime));
      }));
      for (const type of ['layout-shift', 'longtask']) if ((PerformanceObserver.supportedEntryTypes || []).includes(type)) jumps.observe({ type });
      hooks.undo.push(() => jumps.disconnect());
    } catch (_) {
      /* not in this browser */
    }
    flushTimer = setInterval(flush, FLUSH_MS);
    setTimeout(() => snap('start'), 800);
  }

  function stop() {
    if (!hooks) return queue;
    push('--- recording stopped');
    flush();
    on = false;
    clearInterval(flushTimer);
    picTimers.forEach(clearTimeout);
    hooks.undo.forEach((f) => f());
    hooks = null;
    return queue;
  }

  globalThis.TSSRecorder = { start, stop };
})();
