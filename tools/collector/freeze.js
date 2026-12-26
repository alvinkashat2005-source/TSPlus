// The page itself, as it is now: its elements, styles and pictures, without its scripts. tools/replay.mjs opens it again.
(function () {
  const MAX_FILE = 600e3; // a picture or font larger than this is left out
  const DROP = 'script, noscript, link[rel~="preload"], link[rel~="modulepreload"], link[rel~="prefetch"], meta[http-equiv="Content-Security-Policy"], #tsscol-root';
  const absolute = (url) => { try { return new URL(url, location.href).href; } catch (_) { return ''; } };

  /** The rules of a style sheet a script filled in, which its element does not show. */
  function rules(sheet) {
    try { return [...sheet.cssRules].map((r) => r.cssText).join('\n'); } catch (_) { return ''; }
  }

  /** An element's copy, in a document of its own, with what is typed, ticked, picked and scrolled written into it. */
  function copyOf(root, store) {
    const copy = store.importNode(root, true);
    const from = [root, ...root.querySelectorAll('*')];
    const to = [copy, ...copy.querySelectorAll('*')];
    from.forEach((el, i) => {
      const c = to[i];
      if (!c || c.tagName !== el.tagName) return;
      if (el.scrollTop || el.scrollLeft) c.setAttribute('data-col-scroll', `${Math.round(el.scrollLeft)},${Math.round(el.scrollTop)}`);
      if (el.localName === 'input') {
        if (el.type === 'password') c.removeAttribute('value');
        else if (/^(checkbox|radio)$/.test(el.type)) c.toggleAttribute('checked', el.checked);
        else if (el.type !== 'file') c.setAttribute('value', el.value);
      } else if (el.localName === 'textarea') c.textContent = el.value;
      else if (el.localName === 'option') c.toggleAttribute('selected', el.selected);
      else if (el.localName === 'canvas') {
        try { c.setAttribute('data-col-canvas', el.toDataURL()); } catch (_) { /* a picture from another site in it */ }
      } else if (el.localName === 'style' && el.sheet && el.sheet.cssRules.length && !el.textContent.trim()) c.textContent = rules(el.sheet);
      else if (el.localName === 'iframe') {
        c.setAttribute('data-col-frame', el.getAttribute('src') || '');
        c.removeAttribute('src');
      }
      if (el.shadowRoot && el.id !== 'tsscol-root') {
        const t = store.createElement('template');
        t.setAttribute('shadowrootmode', 'open');
        for (const kid of el.shadowRoot.children) t.content.append(copyOf(kid, store));
        c.prepend(t);
      }
    });
    if (copy.querySelectorAll) copy.querySelectorAll(DROP).forEach((el) => el.remove());
    return copy;
  }

  const asDataUrl = (blob) => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(blob);
  });

  /** The page's own style sheets and pictures: [{ url, type, text }], pictures as data: addresses. `known`: already saved. */
  async function files(known) {
    const css = [...document.querySelectorAll('link[rel~="stylesheet"][href]')].map((l) => absolute(l.href));
    const pictures = [...document.images].map((i) => i.currentSrc || i.src);
    for (const el of document.querySelectorAll('[style*="url("]')) pictures.push(...[...el.getAttribute('style').matchAll(/url\(["']?([^"')]+)/g)].map((m) => m[1]));
    const wanted = [...css.map((url) => ({ url, type: 'css' })), ...pictures.map((url) => ({ url: absolute(url), type: 'picture' }))]
      .filter((f, i, all) => /^https:\/\/tss\.ucsd\.edu\//.test(f.url) && !known.has(f.url) && all.findIndex((x) => x.url === f.url) === i);
    const got = await Promise.all(wanted.map(async (f) => {
      try {
        const res = await fetch(f.url, { credentials: 'include', cache: 'force-cache' });
        if (!res.ok) return null;
        if (f.type === 'css') return { ...f, text: await res.text() };
        const blob = await res.blob();
        return blob.size > MAX_FILE ? null : { ...f, text: await asDataUrl(blob) };
      } catch (_) {
        return null; // offline, or gone
      }
    }));
    return got.filter(Boolean);
  }

  /** { html, data }: the page, and what TS+ would ask UI5 about it. */
  function take() {
    const store = document.implementation.createHTMLDocument('');
    const root = copyOf(document.documentElement, store);
    const extra = [...(document.adoptedStyleSheets || [])].map(rules).filter(Boolean);
    if (extra.length) {
      const s = store.createElement('style');
      s.textContent = extra.join('\n');
      (root.querySelector('head') || root).append(s);
    }
    const data = { url: location.href, title: document.title, width: innerWidth, height: innerHeight, ratio: devicePixelRatio, touch: matchMedia('(pointer: coarse)').matches, agent: navigator.userAgent,
      time: Date.now(), zone: new Date().getTimezoneOffset(), ui5: globalThis.TSSSnapshot.ask('tsscol:ui5', 'tsscol:ui5-data') };
    return { html: `<!DOCTYPE html>\n${root.outerHTML}`, data };
  }

  globalThis.TSSFreeze = { take, files };
})();
