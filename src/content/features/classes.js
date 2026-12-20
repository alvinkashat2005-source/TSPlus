/*
 * Schedule of Classes, tidied (from snapshots of the real pages on a phone).
 *
 * Course list: each course is its code with the title under it, instead of a
 * code row plus a centered "Title" pop-in.
 *
 * Course page:
 *  - the three scrolling fact cards (Academic Level, Credits, Course Materials
 *    Fee) become one line: "Upper Division · 4 units";
 *  - the section count and search box only show when there are more than 3
 *    sections;
 *  - each section: internal ID numbers are hidden, "Limit / Available /
 *    Waitlisted" becomes one line ("25 of 196 seats open · 0 waitlisted") and
 *    "Go To Enrollment" becomes a full-width button;
 *  - meetings: "Tu, Th 08:00 am - 09:20 am In Person @ Center Hall Room 119
 *    Final Examination 03/18/2027 ..." becomes one line per meeting and exam;
 *    "Location: UC San Diego" and "Event Status: Scheduled" are hidden (any
 *    other status, such as Cancelled, stays and is highlighted).
 *
 * Nothing is removed from TSS: elements are hidden or have a line added next
 * to them, and turning the setting off puts everything back.
 */
(function () {
  const REASON = 'classes';
  const ADDED = 'data-tssp-soc-add';
  const MARK = 'data-tssp-soc';
  const SECTION_SEARCH_MIN = 4;

  const text = (el) => (el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '');
  const hdrOf = (row) => text(row.querySelector('.sapMListTblSubCntHdr')).replace(/:$/, '');

  /** Adds (or refreshes) a TS+ element next to an anchor, only when its content changes. */
  function place(ctx, anchor, where, key, sig, build) {
    const sel = `[${ADDED}="${key}"]`;
    const near = where === 'after' ? anchor.nextElementSibling : where === 'before' ? anchor.previousElementSibling : anchor.lastElementChild;
    let el = near && near.matches(sel) ? near : null;
    if (el && el.getAttribute('data-sig') === sig) return el;
    const fresh = build();
    fresh.setAttribute(ADDED, key);
    fresh.setAttribute('data-sig', sig);
    if (el) el.replaceWith(fresh);
    else if (where === 'after') anchor.after(fresh);
    else if (where === 'before') anchor.before(fresh);
    else anchor.append(fresh);
    return fresh;
  }

  function hide(ctx, el) {
    if (el && el.getAttribute('data-tssp-hide') !== REASON) ctx.hideEl(el, REASON);
  }

  TSSPlus.register({
    name: 'classes',
    setting: 'tidyClasses',
    topOnly: true,
    start(ctx) {
      this.ctx = ctx;
      this.run = () => this.apply();
      this.unsub = ctx.onMutations(this.run);
      ctx.onReady(this.run);
    },
    update() {
      this.apply();
    },
    stop() {
      this.unsub && this.unsub();
      document.documentElement.classList.remove('tssp-soc');
      document.querySelectorAll(`[${ADDED}]`).forEach((el) => el.remove());
      document.querySelectorAll(`[${MARK}]`).forEach((el) => el.removeAttribute(MARK));
      this.ctx.unhideAll(REASON);
    },

    apply() {
      if (!document.body) return;
      const list = document.querySelector('table.sapMListTbl[id*="YUCSD_CON_MODULEList"]');
      const page = document.querySelector('.sapUxAPObjectPageLayout[id*="YUCSD_CON_MODULEObjectPage"]');
      document.documentElement.classList.toggle('tssp-soc', Boolean(list || page));
      if (list) this.tidyList(list);
      if (page) this.tidyCourse(page);
    },

    /** Course list: a pop-in that only holds the title loses its "Title" label. */
    tidyList(table) {
      for (const cnt of table.querySelectorAll('.sapMListTblSubCnt:not([data-tssp-soc])')) {
        const rows = cnt.querySelectorAll('.sapMListTblSubCntRow');
        if (rows.length === 1 && /^title$/i.test(hdrOf(rows[0]))) cnt.setAttribute(MARK, 'title');
      }
    },

    tidyCourse(page) {
      const ctx = this.ctx;
      const { h } = ctx;

      // One line of facts in place of the scrolling header cards.
      for (const cntr of page.querySelectorAll('.sapMHdrCntr')) {
        if (!cntr.closest('.sapUxAPObjectPageHeaderDetails, .sapFDynamicPageHeader')) continue;
        const facts = [];
        for (const item of cntr.querySelectorAll('.sapMHdrCntrItemCntr')) {
          const title = text(item.querySelector('h3, .sapMTitle'));
          const values = [...item.querySelectorAll('.sapMText')].map(text).filter((v) => !/^[–-]?\s*(empty value)?$/i.test(v));
          if (!values.length) continue;
          const v = values[0];
          if (/credit|unit/i.test(title)) {
            const n = parseFloat(v);
            facts.push(Number.isFinite(n) ? `${n % 1 ? n.toFixed(1) : n} unit${n === 1 ? '' : 's'}` : v);
          } else if (/fee/i.test(title)) {
            if (!/^\$?0(\.0+)?$/.test(v)) facts.push(`Materials fee ${v}`);
          } else if (/level/i.test(title)) facts.push(v);
          else facts.push(`${title}: ${v}`);
        }
        if (!facts.length) continue;
        const line = facts.join(' · ');
        place(ctx, cntr, 'before', 'facts', line, () => h('div', { class: 'tssp-soc-facts' }, line));
        hide(ctx, cntr);
      }

      // Section count and search: only worth it with several sections.
      const blocks = page.querySelectorAll('.socPkgBlock');
      const bar = page.querySelector('.socSectionsToolbar');
      if (bar) {
        if (blocks.length && blocks.length < SECTION_SEARCH_MIN && !(bar.querySelector('input') || {}).value) hide(ctx, bar);
        else if (bar.getAttribute('data-tssp-hide') === REASON) ctx.unhideEl(bar);
      }

      for (const block of blocks) this.tidySection(block);
    },

    tidySection(block) {
      const ctx = this.ctx;
      const { h } = ctx;
      // Seats on one line.
      const seats = block.querySelector('.socPkgSeatsInline');
      const title = block.querySelector('.socPkgTitle');
      if (seats && title) {
        const nums = {};
        let state = 'none';
        for (const st of seats.querySelectorAll('.sapMObjStatus')) {
          const t = text(st.querySelector('.sapMObjStatusText'));
          const m = t.match(/^(limit|available|waitlist(?:ed)?|capacity|enrolled)\s*:\s*(\d+)/i);
          if (m) nums[m[1].toLowerCase().replace(/^waitlist(ed)?$/, 'wait')] = Number(m[2]);
          if (/available/i.test(t)) state = (st.className.match(/sapMObjStatus(Success|Warning|Error)/) || [])[1] || 'none';
        }
        if ('available' in nums || 'limit' in nums) {
          const open = nums.available;
          const parts = [open == null ? `${nums.limit} seats` : nums.limit == null ? `${open} seats open` : `${open} of ${nums.limit} seats open`];
          if ('wait' in nums) parts.push(`${nums.wait} waitlisted`);
          const line = parts.join(' · ');
          const tone = open === 0 ? 'full' : state.toLowerCase();
          place(ctx, title, 'append', 'seats', `${line}|${tone}`, () => h('div', { class: `tssp-soc-seats tssp-soc-${tone}` }, line));
          hide(ctx, seats);
        }
      }

      // Meetings: one line each; generic location and "Scheduled" status hidden.
      for (const row of block.querySelectorAll('.sapMListTblSubCntRow')) {
        const hdr = hdrOf(row);
        const val = row.querySelector('.sapMListTblSubCntVal');
        if (!val) continue;
        if (/^event schedule$/i.test(hdr)) {
          const span = val.querySelector(':scope > .sapMText') || val.firstElementChild;
          const raw = text(span);
          const parts = globalThis.TSSPlusParse.formatEventSchedule(raw);
          if (!parts || !span) continue;
          row.setAttribute(MARK, 'sched');
          place(ctx, span, 'after', 'sched', raw, () => h('div', { class: 'tssp-soc-sched' }, parts.map((p) =>
            h('div', { class: `tssp-soc-meet${p.kind === 'exam' ? ' tssp-soc-exam' : ''}` },
              h('b', {}, p.kind === 'exam' ? `${p.label}${p.day ? ' ' + p.day : ''}` : p.label),
              h('span', {}, p.time),
              p.place ? h('span', { class: 'tssp-soc-place' }, p.place) : null))));
          hide(ctx, span);
        } else if (/^location$/i.test(hdr) && /^uc san diego$/i.test(text(val))) {
          hide(ctx, row);
        } else if (/^(event )?status$/i.test(hdr)) {
          if (/^(scheduled|active|open)$/i.test(text(val))) hide(ctx, row);
          else row.setAttribute(MARK, 'alert');
        }
      }
    }
  });
})();
