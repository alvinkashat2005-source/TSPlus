/*
 * RateMyProfessors ratings next to instructors, inside TSS.
 *
 * Wherever TSS shows an "Instructor" (the details under a section in Schedule
 * of Classes, or an Instructor column), a small chip follows the name: the
 * overall rating, colored. Tapping it opens a TS+ panel with the rating,
 * difficulty, "would take again", tags and the latest reviews, so there is no
 * need to leave TSS.
 *
 * Always on. Looking a name up sends that name, and nothing else, to
 * ratemyprofessors.com (from the background script). The browser can hold back
 * access to that site (Firefox lets you turn it off, and asks again after some
 * updates): then the chip says "Ratings" and tapping it explains and offers it.
 */
(function () {
  const ATTR = 'data-tssp-rmp';
  const LABEL = /^instructors?$|^professors?$|^teachers?$/i;
  const STOP = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'click', 'keydown'];

  const text = (el) => (el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '');

  async function send(msg) {
    if (!chrome.runtime.id) return { status: 'error', error: 'TS+ was updated. Reload this page.' };
    return chrome.runtime.sendMessage(msg).catch((e) => ({ status: 'error', error: String((e && e.message) || e) }));
  }

  /** Name elements (links, or text values) next to an "Instructor" label. */
  function findNames(root) {
    const out = [];
    const addFrom = (val) => {
      const links = [...val.querySelectorAll('a.sapMLnk, a')].filter((a) => !a.closest(`[${ATTR}]`));
      if (links.length) for (const a of links) out.push({ el: a, name: text(a) });
      else {
        const span = val.querySelector('.sapMText') || val;
        // Several instructors: one to a line, or with semicolons.
        for (const part of (span.textContent || '').split(/[;\n]/)) {
          const name = part.replace(/\s+/g, ' ').trim();
          if (name) out.push({ el: span, name, multi: true });
        }
      }
    };
    // Pop-ins under a table row.
    for (const row of root.querySelectorAll('.sapMListTblSubCntRow')) {
      if (row.closest('#tssplus-root')) continue;
      if (LABEL.test(text(row.querySelector('.sapMListTblSubCntHdr')).replace(/:$/, ''))) {
        const val = row.querySelector('.sapMListTblSubCntVal');
        if (val) addFrom(val);
      }
    }
    // A label and its value in a form (a class's enrollment page).
    for (const label of root.querySelectorAll('.sapUiForm .sapMLabel')) {
      if (label.closest('#tssplus-root') || !LABEL.test(text(label).replace(/\s*:$/, ''))) continue;
      const cell = label.closest('.sapUiRespGridBreak, .sapUiFormElementLbl');
      const val = cell && cell.nextElementSibling;
      if (!val || val.matches('.sapUiRespGridBreak')) continue;
      // A box you type or pick the instructor in (the TEA request): what is in it, once you are done with it.
      const input = val.querySelector('input.sapMInputBaseInner');
      if (input) {
        if (input !== document.activeElement) out.push({ el: [...val.children].find((c) => c.contains(input)), name: input.value.trim(), box: true });
      } else if (text(val)) addFrom(val);
    }
    // A column of a table.
    for (const table of root.querySelectorAll('table.sapMListTbl')) {
      const heads = [...table.querySelectorAll(':scope > thead th')];
      const idx = heads.findIndex((th) => LABEL.test(text(th)));
      if (idx < 0) continue;
      for (const tr of table.querySelectorAll(':scope > tbody > tr.sapMListTblRow')) {
        const td = tr.children[idx];
        if (td) addFrom(td);
      }
    }
    return out;
  }

  /** "Jun 17, 2026" for RateMyProfessors' "2026-06-17 20:11:12 +0000 UTC". */
  function reviewDate(s) {
    const d = new Date(`${String(s || '').slice(0, 10)}T12:00:00`);
    return isNaN(d) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function tone(r) {
    return r >= 4 ? 'good' : r >= 3 ? 'ok' : 'bad';
  }

  TSSPlus.register({
    name: 'rmp',
    topOnly: true,
    start(ctx) {
      this.ctx = ctx;
      this.cache = new Map(); // query -> Promise<{ status, teacher }>
      this.run = () => this.apply();
      this.unsub = ctx.onMutations(this.run);
      ctx.onReady(this.run);
      this.onVisible = () => {
        // Back from the settings page: try again if access was just allowed.
        if (document.visibilityState !== 'visible') return;
        for (const [k, p] of this.cache) p.then((r) => r.status === 'noperm' && this.cache.delete(k));
        setTimeout(() => {
          document.querySelectorAll(`.tssp-rmp[data-state="noperm"]`).forEach((c) => c.remove());
          this.apply();
        }, 50);
      };
      document.addEventListener('visibilitychange', this.onVisible);
      this.onLeave = () => setTimeout(this.run, 300); // done picking an instructor
      document.addEventListener('focusout', this.onLeave, true);
    },
    update() {
      this.apply();
    },
    stop() {
      this.unsub && this.unsub();
      document.removeEventListener('visibilitychange', this.onVisible);
      document.removeEventListener('focusout', this.onLeave, true);
      document.querySelectorAll('.tssp-rmp').forEach((el) => el.remove());
    },

    apply() {
      if (!document.body) return;
      const found = findNames(document).map((f) => ({ ...f, query: globalThis.TSSPlusParse.professorQuery(f.name) }));
      const here = new Map(); // element -> who is in it now
      for (const { el, query } of found) here.set(el, [...(here.get(el) || []), query]);
      for (const { el, name, query, box } of found) {
        // Somebody else is there now (picked in a box, or TSS put another class in the row): the last one's chip goes.
        const old = [];
        if (box) old.push(...[...el.parentElement.children].filter((c) => c.classList.contains('tssp-rmp')));
        else for (let c = el.nextElementSibling; c && c.classList.contains('tssp-rmp'); c = c.nextElementSibling) old.push(c);
        for (const c of old) if (!here.get(el).includes(c.getAttribute('data-q'))) c.remove();
        if (!query) continue;
        // Already has its chip right after it (one chip per name for text values).
        let next = el.nextElementSibling;
        let has = false;
        while (next && next.classList.contains('tssp-rmp')) {
          if (next.getAttribute('data-q') === query) has = true;
          next = next.nextElementSibling;
        }
        if (has) continue;
        const chip = this.chip(name, query);
        let at = el;
        while (at.nextElementSibling && at.nextElementSibling.classList.contains('tssp-rmp')) at = at.nextElementSibling;
        at.after(chip);
      }
    },

    lookup(query, name) {
      if (!this.cache.has(query)) {
        this.cache.set(query, send({ type: 'rmpSearch', query }).then((r) => {
          if (!r || r.status !== 'ok') {
            if (!r || r.status !== 'noperm') this.cache.delete(query); // the next tap tries again
            return r || { status: 'error' };
          }
          return { status: 'ok', teacher: globalThis.TSSPlusParse.pickProfessor(name, r.teachers) };
        }));
      }
      return this.cache.get(query);
    },

    chip(name, query) {
      const { h } = this.ctx;
      const chip = h('button', { type: 'button', class: 'tssp-rmp', 'data-q': query, 'data-state': 'loading', title: `RateMyProfessors: ${name}`, 'aria-label': `RateMyProfessors rating for ${name}` },
        h('span', { class: 'tssp-rmp-star', 'aria-hidden': 'true' }, '★'), h('span', { class: 'tssp-rmp-v' }, '…'));
      chip.setAttribute(ATTR, '');
      // Keep TSS from treating the tap as a tap on its row or link.
      for (const type of STOP) {
        chip.addEventListener(type, (e) => {
          e.stopPropagation();
          if (type === 'click') {
            e.preventDefault();
            if (chip.getAttribute('data-state') === 'error') chip.replaceWith(this.chip(name, query));
            this.open(name, query);
          }
        });
      }
      this.lookup(query, name).then((r) => {
        const v = chip.querySelector('.tssp-rmp-v');
        if (r.status === 'noperm') {
          chip.setAttribute('data-state', 'noperm');
          v.textContent = 'Ratings';
        } else if (r.status !== 'ok') {
          chip.setAttribute('data-state', 'error');
          v.textContent = '?';
        } else if (!r.teacher || !r.teacher.numRatings) {
          chip.setAttribute('data-state', 'none');
          v.textContent = 'No ratings';
        } else {
          chip.setAttribute('data-state', tone(r.teacher.avgRating));
          v.textContent = r.teacher.avgRating.toFixed(1);
          chip.setAttribute('aria-label', `RateMyProfessors: ${r.teacher.avgRating.toFixed(1)} out of 5 from ${r.teacher.numRatings} ratings`);
        }
      });
      return chip;
    },

    async open(name, query) {
      const { h } = this.ctx;
      if (this.opening === query) return; // tapped again while it loads: a second panel would close the first
      this.opening = query;
      const r = await this.lookup(query, name);
      if (this.opening !== query) return; // another one was tapped since
      this.opening = null;
      let details = null;
      const panel = this.ctx.openPanel({
        id: 'rmp',
        title: name,
        width: 480,
        render: (body) => body.append(...this.renderPanel(h, name, query, r, details))
      });
      if (panel && r.status === 'ok' && r.teacher && r.teacher.numRatings) {
        const d = await send({ type: 'rmpDetails', id: r.teacher.id });
        if (d && d.status === 'ok' && d.teacher) {
          details = d.teacher;
          if (panel.body.isConnected) panel.rerender();
        }
      }
    },

    renderPanel(h, name, query, r, d) {
      const search = `https://www.ratemyprofessors.com/search/professors/1079?q=${encodeURIComponent(query)}`;
      if (r.status === 'noperm') {
        return [h('div', { class: 'section' },
          h('p', {}, 'TS+ can show RateMyProfessors ratings next to instructors, right here in TSS.'),
          h('p', { class: 'muted' }, 'To look them up, TS+ sends the instructor names on the page to ratemyprofessors.com. Nothing else is sent. Your browser is not letting TS+ reach that site: allow it once.'),
          h('button', { class: 'btn primary', onclick: () => send({ type: 'openRatings' }) }, 'Allow ratings'))];
      }
      if (r.status !== 'ok') {
        return [h('div', { class: 'section' }, h('p', {}, 'RateMyProfessors could not be reached right now.'), h('p', { class: 'muted' }, r.error || ''))];
      }
      const t = d || r.teacher;
      if (!t || !t.numRatings) {
        return [h('div', { class: 'section' },
          h('p', {}, `No ratings found for ${name} at UC San Diego.`),
          h('a', { class: 'btn', href: search, target: '_blank', rel: 'noopener' }, 'Search RateMyProfessors ↗'))];
      }
      const pct = t.wouldTakeAgainPercent >= 0 ? `${Math.round(t.wouldTakeAgainPercent)}%` : '–';
      const tags = (t.teacherRatingTags || []).slice().sort((a, b) => b.tagCount - a.tagCount).slice(0, 6);
      return [
        h('div', { class: 'section rmp-head' },
          h('div', { class: `rmp-score rmp-${tone(t.avgRating)}` }, h('b', {}, t.avgRating.toFixed(1)), h('span', {}, '/ 5')),
          h('div', {},
            h('div', { class: 'rmp-name' }, `${t.firstName} ${t.lastName}`),
            h('div', { class: 'muted' }, [t.department, `${t.numRatings} rating${t.numRatings === 1 ? '' : 's'}`].filter(Boolean).join(' · ')))),
        h('div', { class: 'section rmp-stats' },
          h('div', { class: 'stat' }, h('div', { class: 'v' }, t.avgDifficulty ? t.avgDifficulty.toFixed(1) : '–'), h('div', { class: 'l' }, 'Difficulty / 5')),
          h('div', { class: 'stat' }, h('div', { class: 'v' }, pct), h('div', { class: 'l' }, 'Would take again'))),
        tags.length ? h('div', { class: 'section rmp-tags' }, tags.map((g) => h('span', { class: 'badge' }, g.tagName))) : null,
        h('div', { class: 'section' },
          h('h3', {}, 'Latest reviews'),
          d ? (d.ratings || []).map((c) => h('div', { class: 'rmp-review' },
            h('div', { class: 'rmp-review-head' },
              h('b', {}, c.class || 'Class'),
              h('span', { class: 'muted' }, [c.helpfulRating ? `Quality ${c.helpfulRating}` : '', c.difficultyRating ? `Difficulty ${c.difficultyRating}` : '',
                c.grade ? `Grade ${c.grade}` : '', reviewDate(c.date)].filter(Boolean).join(' · '))),
            h('p', {}, c.comment || ''))) : h('p', { class: 'muted' }, 'Loading reviews…')),
        h('div', { class: 'section' },
          h('a', { class: 'btn', href: `https://www.ratemyprofessors.com/professor/${t.legacyId}`, target: '_blank', rel: 'noopener' }, 'All reviews on RateMyProfessors ↗'),
          h('p', { class: 'muted' }, 'Ratings and reviews come from RateMyProfessors as written by students. Make sure it is the right person: TS+ matches by name.'))
      ].filter(Boolean);
    }
  });
})();
