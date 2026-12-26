/*
 * Tidies the TSS home page:
 *  - One page: on computers, TSS's separate cards become one panel: your name,
 *    the apps as icons, your courses in a row, and the calendar beside them, so
 *    there is nothing to scroll to (data-tssp-spot says what each card is;
 *    page.css lays them out under html.tssp-ovpdesk)
 *  - Main campus mode: hides the "Extended Studies (DES)" and "UCSD Alumni"
 *    sections, which do not apply to main campus students
 *  - App grid: turns long link lists ("TSS Apps", "More Links")
 *    into a grid of icons, like a phone's home screen
 *  - Empty widgets: drops big "nothing here" illustrations
 *  - One link card: the useful "More Links - Main Campus" links
 *    join "TSS Apps - Main Campus" and the More Links card goes away (Canvas,
 *    Class Planner and the voter registration link are left out). The added
 *    tiles are copies that press TSS's own link, which stays in the page.
 *  - Profile: the big card with your photo, email and address
 *    becomes a slim bar at the top with your name and TSN; tap it to see
 *    the rest (TSS's own card, unchanged)
 *  - Marks each section so dark mode can outline it
 *
 * The real TSS home page (#YStudent-Overview) is a SAP Fiori "Overview Page":
 * each section is a card (.easyScanLayoutItemWrapper) titled by
 * .sapOvpCardTitle, and the cards are positioned by script, in an order that
 * differs from the page source. This was confirmed from a TS+ snapshot of the
 * real page. The cards are put back into normal flow (on phones, keeping their
 * on-screen order) so hidden or shrunken cards do not leave holes.
 *
 * Other pages fall back to finding sections from their titles: a section is
 * the largest block around a title that does not also contain another title
 * of the same kind.
 */
(function () {
  const HEAD_SEL = '.sapMTitle, .sapFCardTitle, .sapMPanelHdr, .sapUshellSectionTitle, .sapUxAPObjectPageSectionTitle, ' +
    '.sapMObjectHeaderTitle, [role=heading], h1, h2, h3, h4, h5, h6, ' +
    // UI5 Web Components keep the title in an attribute; the text itself is in a shadow root.
    'ui5-title, ui5-card-header[title-text], [title-text], [header-text]';
  const ROW_SEL = 'li, [role=listitem], .sapMLIB';
  const ICON_SEL = 'img, svg, .sapUiIcon, .sapMImg, .sapMAvatar, .sapFAvatar';
  const ROW_ARROW = '.sapMLIBType, .sapMLIBImgNav, .sapMLIBImgDet, .sapMLIBIconDet, .sapMLIBIconDel';
  const DATA_ROW = '.sapMObjLItem, .sapMLIBTypeDetail, .sapMListTblRow, .sapMTreeItemBase, [role=treeitem]';
  const NOT_APPS = '.sapUiForm, .sapMWizard'; // lists inside a form are never app links
  const OVP_CARD = '.easyScanLayoutItemWrapper';
  const TOP_GAP = 8; // px between the top bar and the first home card on phones
  const DESK_GAP = 16; // the same on computers
  const NOT_FOR_MAIN_CAMPUS = [/^Extended Studies(\s*\(DES\))?$/i, /^UCSD Alumni$/i];
  const VOLATILE = /^(sapMFocus|sapMLIBFocus|sapUiFocus|sapMPressed|sapMActive|sapMHover|tssp-)/;
  const MARKS = ['data-tssp-section', 'data-tssp-grid', 'data-tssp-tile', 'data-tssp-tile-icon',
    'data-tssp-tile-text', 'data-tssp-tile-extra', 'data-tssp-flat', 'data-tssp-me', 'data-tssp-spot'];
  const PHONE = '(max-width: 640px)';
  const APPS_CARD = /^TSS Apps\b/i;
  const LINKS_CARD = /^More Links\b/i;
  const DES_CARD = /^Extended Studies\b/i;
  // TSS calls it "View All Courses (Click here)" when the page first opens and "Enrolled Courses" later.
  const COURSES_CARD = /^(view all|enrolled|booked|my)\b.*\b(courses|modules)\b/i;
  const NO_DATA = '.sapMListNoData'; // TSS's "No data" row, which it can leave in a list that has filled up since
  const HOME = /^#?$|^#(Shell-home|YStudent-Overview)(?![\w-])/;
  const WAIT_MS = 2000; // going home, the half-built page stays out of sight this long at most
  const PICTURES_MS = 900; // ...and once the apps are in place, this long for their pictures
  const FILL_MS = 3500; // ...and "No modules booked", which TSS shows before it has asked, this long
  const LINKS_LEFT_OUT = [/^canvas$/i, /^class planner$/i, /register to vote/i];

  const text = (el) => (el.getAttribute('title-text') || el.getAttribute('header-text') || el.textContent || '').replace(/\s+/g, ' ').trim();
  const sig = (el) => el.tagName + '.' + [...el.classList].filter((c) => !VOLATILE.test(c)).sort().join('.');

  /** An Overview Page card's title: the one in its header, not "No classes" further down. */
  function ovpTitle(card) {
    const t = card.querySelector('.ovpHeaderContainer .sapOvpCardTitle') || card.querySelector('.sapOvpCardTitle');
    return t ? text(t) : '';
  }

  function headings(doc) {
    const all = [...doc.querySelectorAll(HEAD_SEL)].filter((h) => {
      if (h.closest('#tssplus-root') || h.closest(OVP_CARD)) return false;
      const t = text(h);
      return t.length >= 2 && t.length <= 60 && !h.querySelector(HEAD_SEL); // innermost only
    });
    return all;
  }

  /** The block that belongs to one title, or null when it cannot be told apart. `sigs`: each title's sig, worked out once. */
  function sectionFor(heading, all, sigs) {
    const s = sigs.get(heading);
    const peers = all.filter((x) => x !== heading && sigs.get(x) === s);
    if (!peers.length) return null;
    let cur = heading;
    while (cur.parentElement) {
      const p = cur.parentElement;
      if (peers.some((x) => p.contains(x))) return cur === heading ? null : cur;
      if (p === cur.ownerDocument.body) break;
      cur = p;
    }
    return null;
  }

  /** Every element strictly between `top` and `leaf`. */
  function between(top, leaf) {
    const out = [];
    for (let el = leaf.parentElement; el && el !== top; el = el.parentElement) out.push(el);
    return out;
  }

  function firstTextElement(row, skip) {
    const walker = row.ownerDocument.createTreeWalker(row, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.data.trim() && !(skip && skip.contains(n)) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT)
    });
    const n = walker.nextNode();
    return n ? n.parentElement : null;
  }

  /** The profile card's name and TSN (the avatar row of its quick view), or null when it is not that card. */
  function profileOf(card) {
    const qv = card.querySelector('.sapMQuickViewCard');
    const row = qv && qv.querySelector('.sapUiHLayout');
    const name = row && row.querySelector('.sapMLnk, .sapMTitle, .sapMText');
    if (!name) return null;
    const id = [...row.querySelectorAll('.sapMText, .sapMLabel')].find((el) => el !== name && /\d/.test(el.textContent));
    return { name: text(name), id: id ? text(id) : '' };
  }

  /** Gives a copied tile the picture its original shows now, unless that one already failed to load in the copy. */
  function syncPicture(copy, original) {
    const img = copy.querySelector('img');
    const src = original && (original.querySelector('img') || {}).getAttribute?.('src');
    if (!img) return;
    if (img.getAttribute('loading')) img.removeAttribute('loading');
    if (!img.hasAttribute('data-tssp-pic')) {
      img.setAttribute('data-tssp-pic', '');
      // A missing sharper file ("name@2.png"): fall back to the plain one, as TSS does for its own tiles.
      img.addEventListener('error', () => {
        const cur = img.getAttribute('src') || '';
        const plain = cur.replace(/@\d(\.\w+)(?=$|[?#])/, '$1');
        img.setAttribute('data-tssp-bad', cur);
        if (plain !== cur) img.setAttribute('src', plain);
      });
    }
    if (src && img.getAttribute('src') !== src && img.getAttribute('data-tssp-bad') !== src) img.setAttribute('src', src);
  }

  /** How many marks a grid has inside. It is noted on the list, so one that UI5 takes off (a picture drawn again) is missed. */
  const marksIn = (list) => String(list.querySelectorAll('[data-tssp-tile], [data-tssp-tile-icon], [data-tssp-tile-text], [data-tssp-tile-extra], [data-tssp-flat]').length);
  /** A section whose icon grid is there and whole. */
  function gridded(section) {
    const list = section.querySelector('[data-tssp-grid]');
    return Boolean(list) && list.getAttribute('data-tssp-grid') === marksIn(list) && ![...list.children].some((r) => !r.hasAttribute('data-tssp-tile') && r.matches(`li:not(${NO_DATA})`));
  }

  /** Marks a list of icon + label rows so CSS can lay it out as a grid. */
  function gridify(section) {
    const rows = [...section.querySelectorAll(ROW_SEL)].filter((r) => !r.querySelector(ROW_SEL) && !r.matches(NO_DATA));
    const groups = new Map();
    for (const r of rows) {
      const g = groups.get(r.parentElement) || [];
      g.push(r);
      groups.set(r.parentElement, g);
    }
    const [list, items] = [...groups.entries()].sort((a, b) => b[1].length - a[1].length)[0] || [];
    // Two links are enough in a home page card (UCSD Alumni); elsewhere a pair of rows can be anything.
    if (!list || items.length < (section.matches(OVP_CARD) ? 2 : 3) || list.closest(NOT_APPS)) return;
    const tiles = [];
    for (const row of items) {
      // Data rows (My Courses and the like) are not app links, and a row's ">" arrow is not its icon.
      if (row.matches(DATA_ROW)) return;
      const icon = [...row.querySelectorAll(ICON_SEL)].find((el) => !el.matches(ROW_ARROW));
      const label = icon && firstTextElement(row, icon);
      if (!icon || !label || label === row || label.contains(icon) || icon.contains(label)) return; // not an icon list
      if (!/[A-Za-z]/.test(text(label)) || (icon.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_PRECEDING)) return; // a tile's icon comes first, then its name
      tiles.push({ row, icon, label });
    }
    for (const { row, icon, label } of tiles) {
      row.setAttribute('data-tssp-tile', '');
      icon.setAttribute('data-tssp-tile-icon', '');
      label.setAttribute('data-tssp-tile-text', '');
      const path = new Set([...between(row, icon), ...between(row, label)]);
      // Flatten wrappers so the icon and label become direct grid children;
      // hide everything else in the row (arrows, descriptions, counters).
      for (const el of path) el.setAttribute('data-tssp-flat', '');
      for (const el of [row, ...path]) {
        for (const child of el.children) {
          if (child !== icon && child !== label && !path.has(child)) child.setAttribute('data-tssp-tile-extra', '');
        }
      }
    }
    list.setAttribute('data-tssp-grid', marksIn(list));
  }

  function spacedText(root) {
    const walker = (root.ownerDocument || root).createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const parts = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) parts.push(n.data);
    return parts.join(' ');
  }

  /** Drops big illustrations from sections that say there is nothing to show. */
  function tidyEmpty(section, ctx) {
    const pictures = ctx.deepQueryAll(section, '.sapMIllustratedMessageIllustration, ui5-illustrated-message, svg, img').filter((el) => !el.hasAttribute('data-tssp-hide'));
    if (!pictures.length) return; // most sections, on every change of the page
    // Join text pieces with spaces: TSS puts "Upcoming Classes", "0 classes" and
    // "No classes" in separate elements, so textContent runs them together.
    const words = [section, ...ctx.shadowRoots(section)].map(spacedText).join(' ');
    if (!/\b(no|0) (classes|events|items|tasks|results|data|courses)\b|nothing (to show|here)/i.test(words)) return;
    for (const el of pictures) if (el.getBoundingClientRect().height >= 90) ctx.hideEl(el, 'empty');
  }

  TSSPlus.register({
    name: 'home',
    start(ctx) {
      this.ctx = ctx;
      this.order = new WeakMap();
      this.phone = matchMedia(PHONE);
      this.run = () => this.apply();
      ctx.onReady(this.run);
      this.unsub = ctx.onMutations(this.run);
      // TSS keeps building the page after it loads, and web components render
      // without changes this observer can see, so check again a few times early on.
      this.timers = [600, 1500, 3000, 6000, 10000].map((ms) => setTimeout(this.run, ms));
      this.onHash = () => {
        this.arrive();
        [300, 1200, 3000].forEach((ms) => this.timers.push(setTimeout(this.run, ms)));
      };
      this.arrive();
      window.addEventListener('hashchange', this.onHash);
      this.onWidth = () => {
        // Off phones, only the home page's cards have icon grids.
        if (!this.phone.matches) {
          for (const m of MARKS) document.querySelectorAll(`[${m}]`).forEach((el) => el.closest(OVP_CARD) || el.removeAttribute(m));
        }
        this.apply();
      };
      this.phone.addEventListener('change', this.onWidth);
      this.watchDrag();
      this.onCourse = (e) => this.openCourse(e);
      document.addEventListener('click', this.onCourse, true);
      document.addEventListener('keydown', this.onCourse, true);
    },
    update() {
      this.apply();
    },

    /**
     * Going home, TSS shows its cards as bare lists with other titles, moves the keyboard to your picture,
     * which scrolls the page down, and fills everything in over the next second or two. It stays out of
     * sight until the apps are there, and at the top until you scroll it yourself.
     */
    arrive() {
      const html = document.documentElement;
      (this.arrival || []).forEach((undo) => undo());
      this.arrival = null;
      html.classList.remove('tssp-homewait', 'tssp-homefill');
      if (!this.ctx.isTop || !HOME.test(location.hash)) return;
      html.classList.add('tssp-homewait', 'tssp-homefill');
      this.griddedAt = 0;
      const mine = ['wheel', 'touchstart', 'keydown', 'pointerdown'];
      const onTop = (e) => { if (e.target.matches?.('.sapFDynamicPageContentWrapper') && e.target.scrollTop && e.target.querySelector(OVP_CARD)) e.target.scrollTop = 0; };
      const letGo = () => {
        document.removeEventListener('scroll', onTop, true);
        mine.forEach((t) => window.removeEventListener(t, letGo, true));
      };
      document.addEventListener('scroll', onTop, true);
      const pictures = (e) => { if (e.target.tagName === 'IMG' && html.classList.contains('tssp-homewait')) this.settle([...document.querySelectorAll(OVP_CARD)]); };
      document.addEventListener('load', pictures, true);
      mine.forEach((t) => window.addEventListener(t, letGo, { capture: true, passive: true }));
      const looks = setInterval(() => { if (this.griddedAt && html.classList.contains('tssp-homewait')) this.settle([...document.querySelectorAll(OVP_CARD)]); }, 100);
      const timers = [setTimeout(() => { html.classList.remove('tssp-homewait'); clearInterval(looks); }, WAIT_MS), setTimeout(() => { html.classList.remove('tssp-homefill'); letGo(); }, FILL_MS)];
      this.arrival = [letGo, () => document.removeEventListener('load', pictures, true), () => clearInterval(looks), ...timers.map((t) => () => clearTimeout(t))];
    },
    /** Shows the home page once the apps are in their grid with their pictures, and the courses once they are there. */
    settle(cards) {
      const html = document.documentElement;
      const apps = html.classList.contains('tssp-homewait') && cards.find((c) => (APPS_CARD.test(ovpTitle(c)) || DES_CARD.test(ovpTitle(c))) && gridded(c));
      if (apps) {
        // TSS asks for each picture under a name that does not exist first, and shows a broken one meanwhile.
        const whole = [...apps.querySelectorAll('img')].every((i) => i.complete && i.naturalWidth) &&
          (Boolean(apps.querySelector('[data-tssp-copy]')) || !cards.some((c) => LINKS_CARD.test(ovpTitle(c))));
        this.griddedAt = this.griddedAt || Date.now();
        if (whole || Date.now() - this.griddedAt > PICTURES_MS) html.classList.remove('tssp-homewait');
      }
      if (html.classList.contains('tssp-homefill') && cards.some((c) => c.querySelector('.sapMObjLItem') && !/^(View All|Booked)\b/i.test(ovpTitle(c)))) html.classList.remove('tssp-homefill'); // terms.js names the card
    },

    clear() {
      const html = document.documentElement;
      (this.arrival || []).forEach((undo) => undo());
      html.classList.remove('tssp-homewait', 'tssp-homefill');
      html.classList.remove('tssp-appgrid', 'tssp-tidy', 'tssp-ovpflow', 'tssp-ovpdesk');
      html.style.removeProperty('--tssp-ovp-pull');
      html.style.removeProperty('--tssp-ovp-shift');
      document.querySelectorAll(OVP_CARD).forEach((c) => {
        c.style.removeProperty('order');
        c.style.removeProperty('--tssp-row');
      });
      document.querySelectorAll('.tssp-me').forEach((b) => b.remove());
      document.querySelectorAll('[data-tssp-copy]').forEach((el) => el.remove());
      this.ctx.unhideAll('links');
      for (const m of MARKS) document.querySelectorAll(`[${m}]`).forEach((el) => el.removeAttribute(m));
      this.ctx.unhideAll('campus');
      this.ctx.unhideAll('empty');
    },
    apply() {
      const s = this.ctx.settings;
      const html = document.documentElement;
      if (!document.body) return;
      html.classList.add('tssp-appgrid');
      html.classList.add('tssp-tidy');
      if (!s.mainCampusMode) this.ctx.unhideAll('campus');

      this.applyOverview(s);

      const all = headings(document);
      const sigs = new Map(all.map((h) => [h, sig(h)]));
      for (const h of all) {
        const section = sectionFor(h, all, sigs);
        if (!section) continue;
        const title = text(h);
        if (section.getAttribute('data-tssp-section') !== title) section.setAttribute('data-tssp-section', title);
        if (s.mainCampusMode && NOT_FOR_MAIN_CAMPUS.some((re) => re.test(title))) {
          this.ctx.hideEl(section, 'campus');
          continue;
        }
        if (this.phone.matches && !gridded(section)) gridify(section);
        tidyEmpty(section, this.ctx);
      }
    },
    /** Puts Overview Page cards into normal flow, keeping their on-screen order. */
    flowCards(cards) {
      const html = document.documentElement;
      const desk = !this.phone.matches;
      const known = (c) => this.order.has(c) || c.hasAttribute('data-tssp-hide');
      if (!cards.every(known)) {
        // Measure where TSS put each card, with our layout switched off for a moment.
        html.classList.remove('tssp-ovpflow', 'tssp-ovpdesk');
        const spots = cards.map((c) => ({ c, r: c.getBoundingClientRect() }));
        for (const { c, r } of spots) if (!c.hasAttribute('data-tssp-hide') && r.height) this.order.set(c, r.top * 10000 + r.left);
      }
      html.classList.add('tssp-ovpflow');
      html.classList.toggle('tssp-ovpdesk', desk);
      const sorted = cards.filter((c) => this.order.has(c)).sort((a, b) => this.order.get(a) - this.order.get(b));
      const me = sorted.find((c) => profileOf(c));
      if (me) sorted.unshift(...sorted.splice(sorted.indexOf(me), 1)); // the profile bar goes first
      sorted.forEach((c, i) => {
        if (c.style.getPropertyValue('order') !== String(i)) c.style.setProperty('order', String(i), 'important');
      });
      if (desk) this.placeCards(sorted, me);
      this.trimTop(sorted, desk);
    },

    /**
     * TSS lets you drag its cards around, which breaks a page laid out as one panel. Its
     * code (sap.ovp UIActions, listening on the layout or a box around it) remembers the
     * card under a press, and any later move drags that card until it hears of a release.
     * It can miss the release: when you let go outside the cards, and in Firefox when the
     * browser drags selected text or a picture. So it is told of one right after every
     * press, and gets no moves while the button is down. On touch screens a drag starts by
     * holding a card: a hold that long is ended for TSS just before that.
     * It goes by the layout, not by what was pressed: a calendar that is still loading
     * draws its days again, and the day under the mouse is gone by then.
     */
    watchDrag() {
      const LAYOUT = '.sapUshellEasyScanLayout';
      const HOLD_MS = 250;
      const layoutOf = (e) => {
        const el = e.target && (e.target.nodeType === Node.TEXT_NODE ? e.target.parentElement : e.target); // Firefox: the text itself, when it drags a selection
        return el && el.closest ? el.closest(LAYOUT) : null;
      };
      let from = null; // the layout, while a press that began on a card lasts
      let told = 0;
      let hold = 0;
      const release = (layout, type) => {
        // Straight to TSS's drag code, without bubbling: the card's own buttons and UI5 must not see a second release.
        for (let at = layout; at && !at.classList.contains('sapUiComponentContainer'); at = at.parentElement) {
          at.dispatchEvent(type === 'mouseup' ? new MouseEvent('mouseup') : new TouchEvent('touchend', { changedTouches: [] }));
        }
      };
      this.dragEvents = [
        ['mousedown', (e) => {
          clearTimeout(told);
          const layout = layoutOf(e);
          from = e.button === 0 ? layout : null;
          if (from) told = setTimeout(release, 0, layout, 'mouseup'); // once TSS has seen the press
        }],
        ['mousemove', (e) => {
          if (!from) return;
          if (e.buttons & 1) e.stopImmediatePropagation();
          else from = null; // let go where the page could not see it
        }],
        ['mouseup', () => { from = null; }],
        ['dragstart', (e) => { if (layoutOf(e)) e.preventDefault(); }],
        ['touchstart', (e) => {
          clearTimeout(hold);
          const layout = layoutOf(e);
          if (layout) hold = setTimeout(release, HOLD_MS, layout, 'touchend');
        }],
        ['touchend', () => clearTimeout(hold)],
        ['touchcancel', () => clearTimeout(hold)]
      ];
      for (const [type, fn] of this.dragEvents) window.addEventListener(type, fn, { capture: true, passive: type === 'touchstart' });
    },

    /** "Enrolled Courses" opens My Courses; a course under it opens that course. TSS's own rows do nothing. */
    openCourse(e) {
      if (e.type === 'keydown' ? e.key !== 'Enter' : e.button || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const card = e.target.closest && e.target.closest(OVP_CARD);
      if (!card || !(COURSES_CARD.test(ovpTitle(card)) || card.querySelector('.sapMObjLItem')) || document.documentElement.classList.contains('tssp-picking')) return;
      const row = e.target.closest('.sapMObjLItem');
      if (!row && !e.target.closest('.ovpHeaderContainer, .sapMCLI')) return;
      e.preventDefault();
      e.stopPropagation();
      const P = globalThis.TSSPlusParse;
      const attrs = row ? [...row.querySelectorAll('.sapMObjectAttributeDiv')].map(text) : [];
      globalThis.TSSPlusCourses.open(row && { code: attrs.map(P.findCourseCode).find(Boolean) || '', q: attrs.map(P.quarterFromTerm).find(Boolean) || '' });
    },

    /** On computers, says what each card is, so page.css can give it its place in the panel. */
    placeCards(sorted, me) {
      const seen = new Set();
      const appsRe = sorted.some((c) => APPS_CARD.test(ovpTitle(c))) ? APPS_CARD : DES_CARD;
      let row = 5; // rows 1 to 4: classes saved for your pass, you, apps, courses
      for (const c of sorted) {
        const title = ovpTitle(c);
        let spot = c === me ? 'me' : appsRe.test(title) ? 'apps' : COURSES_CARD.test(title) || c.querySelector('.sapMObjLItem, [id*="idBookModuleView"]') ? 'courses' : c.querySelector('.sapUiCal') ? 'classes' : 'more';
        // While TSS redraws a card it has no title or content for a moment: it keeps its place.
        if (spot === 'more') spot = c.getAttribute('data-tssp-spot') || spot;
        if (spot !== 'more' && seen.has(spot)) spot = 'more';
        seen.add(spot);
        if (c.getAttribute('data-tssp-spot') !== spot) c.setAttribute('data-tssp-spot', spot);
        const at = spot === 'more' ? String(row++) : '';
        if (c.style.getPropertyValue('--tssp-row') !== at) c.style.setProperty('--tssp-row', at);
      }
    },

    /** Removes the empty band between the top bar and the first card (on computers, the panel), leaving a small gap. */
    trimTop(sorted, desk) {
      const html = document.documentElement;
      // TS+'s pass card (pass.js) goes above the cards when it is there.
      const mine = document.querySelector('.sapUshellEasyScanLayoutInner > .tssp-pass-card');
      const first = mine || sorted.find((c) => !c.hasAttribute('data-tssp-hide') && c.getBoundingClientRect().height);
      const scroller = first && first.closest('.sapFDynamicPageContentWrapper');
      const box = first && (desk ? first.closest('.sapUshellEasyScanLayoutInner') : first.querySelector('.sapOvpBaseCard') || first);
      if (!scroller || !box) return;
      const pull = parseFloat(html.style.getPropertyValue('--tssp-ovp-pull')) || 0;
      const gap = box.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop + pull;
      if (desk) this.center(box, scroller);
      const next = Math.max(0, Math.round(gap - (desk ? DESK_GAP : TOP_GAP)));
      if (next !== pull) html.style.setProperty('--tssp-ovp-pull', next + 'px');
    },

    /** TSS leaves more room on the left of the cards than on the right: the panel goes in the middle. */
    center(panel, scroller) {
      const html = document.documentElement;
      const now = parseFloat(html.style.getPropertyValue('--tssp-ovp-shift')) || 0;
      const a = panel.getBoundingClientRect();
      const b = scroller.getBoundingClientRect();
      const next = Math.round(now + (b.left + scroller.clientWidth / 2) - (a.left + a.width / 2));
      if (next !== now) html.style.setProperty('--tssp-ovp-shift', next + 'px');
    },

    applyOverview(s) {
      const cards = [...document.querySelectorAll(OVP_CARD)];
      if (!cards.length) return;
      this.flowCards(cards);
      this.mergeLinks(cards);
      for (const card of cards) {
        const title = ovpTitle(card);
        if (title && card.getAttribute('data-tssp-section') !== title) card.setAttribute('data-tssp-section', title);
        const campus = NOT_FOR_MAIN_CAMPUS.some((re) => re.test(title));
        if (campus && s.mainCampusMode) {
          this.ctx.hideEl(card, 'campus');
          continue;
        }
        if (card.getAttribute('data-tssp-hide') === 'campus') this.ctx.unhideEl(card);
        this.profileBar(card);
        // Again when the grid has a row that is not a tile yet: a link copied from More Links after TSS redrew
        // that card comes without the tile marks (seen on the real site: icon cut off, arrow, no name).
        if (!gridded(card)) gridify(card);
        tidyEmpty(card, this.ctx);
      }
      this.settle(cards);
    },

    /** More Links joins TSS Apps: copies of the kept links, More Links hidden. */
    mergeLinks(cards) {
      const apps = cards.find((c) => APPS_CARD.test(ovpTitle(c)));
      const links = cards.find((c) => LINKS_CARD.test(ovpTitle(c)));
      // Only the links: the card's title row is a list item too.
      const rowsOf = (card) => [...(card.querySelector('.sapOvpCardContentContainer') || card).querySelectorAll(ROW_SEL)]
        .filter((r) => !r.querySelector(ROW_SEL) && !r.hasAttribute('data-tssp-copy') && !r.matches(NO_DATA));
      const labelOf = (row) => {
        const t = row.querySelector('[data-tssp-tile-text], .sapMSLITitleOnly, .sapMSLITitle') || firstTextElement(row, row.querySelector(ICON_SEL));
        return t ? text(t) : '';
      };
      const appRows = apps ? rowsOf(apps) : [];
      if (!apps || !links || !appRows.length) {
        document.querySelectorAll('[data-tssp-copy]').forEach((el) => el.remove());
        if (links && links.getAttribute('data-tssp-hide') === 'links') this.ctx.unhideEl(links);
        return;
      }
      const list = appRows[appRows.length - 1].parentElement;
      const have = new Set([...list.querySelectorAll('[data-tssp-copy]')].map((el) => el.getAttribute('data-tssp-copy')));
      const taken = new Set(appRows.map(labelOf));
      for (const row of rowsOf(links)) {
        const label = labelOf(row);
        if (!label || have.has(label) || taken.has(label) || LINKS_LEFT_OUT.some((re) => re.test(label))) continue;
        list.append(this.copyTile(row, label, links));
      }
      // TSS settles a tile's picture after drawing it (it tries a sharper "@2" file first): keep the copies' pictures in step.
      const originals = new Map(rowsOf(links).map((r) => [labelOf(r), r]));
      const copies = [...list.querySelectorAll('[data-tssp-copy]')];
      for (const copy of copies) syncPicture(copy, originals.get(copy.getAttribute('data-tssp-copy')));
      // In TSS's order, also when one came later than the rest.
      const order = [...originals.keys()];
      const at = (copy) => order.indexOf(copy.getAttribute('data-tssp-copy'));
      if (copies.some((c, i) => i && at(c) < at(copies[i - 1]))) list.append(...copies.sort((a, b) => at(a) - at(b)));
      if (links.getAttribute('data-tssp-hide') !== 'links') this.ctx.hideEl(links, 'links');
    },

    /** A copy of a More Links tile that presses the original (found again by its label, in case TSS redrew it). */
    copyTile(row, label, card) {
      const copy = row.cloneNode(true);
      for (const el of [copy, ...copy.querySelectorAll('[id]')]) el.removeAttribute('id');
      copy.removeAttribute('data-tssp-hide');
      copy.setAttribute('data-tssp-copy', label);
      copy.setAttribute('tabindex', '0');
      const press = () => {
        const now = [...card.querySelectorAll(ROW_SEL)].find((r) => !r.hasAttribute('data-tssp-copy') && text(r) === text(row)) || row;
        const opts = { bubbles: true, cancelable: true, composed: true, view: window };
        for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
          now.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, opts));
        }
        now.click();
      };
      // The copy sits in TSS's own list, which would treat taps on it as its own; it handles them itself.
      for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'keyup']) {
        copy.addEventListener(type, (e) => e.stopPropagation());
      }
      copy.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        press();
      });
      copy.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          press();
        }
      });
      return copy;
    },

    /** The profile card shows only a bar with name and TSN until it is tapped. */
    profileBar(card) {
      const bar = card.querySelector('.tssp-me');
      const who = profileOf(card);
      if (!who) {
        if (bar) bar.remove();
        if (card.hasAttribute('data-tssp-me')) card.removeAttribute('data-tssp-me');
        return;
      }
      const state = this.meOpen ? 'open' : 'closed';
      if (card.getAttribute('data-tssp-me') !== state) card.setAttribute('data-tssp-me', state);
      const label = `${who.name}|${who.id}`;
      if (bar && bar.dataset.who === label) return;
      const { h } = this.ctx;
      const next = h('button', { type: 'button', class: 'tssp-me', 'data-who': label, 'aria-expanded': String(Boolean(this.meOpen)),
        onclick: () => {
          this.meOpen = !this.meOpen;
          next.setAttribute('aria-expanded', String(this.meOpen));
          card.setAttribute('data-tssp-me', this.meOpen ? 'open' : 'closed');
        } },
      h('span', { class: 'tssp-me-text' },
        h('span', { class: 'tssp-me-name' }, who.name),
        who.id ? h('span', { class: 'tssp-me-id' }, `TSN ${who.id}`) : null),
      h('span', { class: 'tssp-me-chev', 'aria-hidden': 'true' }));
      const top = card.querySelector('.sapOvpBaseCard') || card;
      if (bar) bar.replaceWith(next);
      else top.prepend(next);
    },

    stop() {
      this.phone && this.phone.removeEventListener('change', this.onWidth);
      for (const [type, fn] of this.dragEvents || []) window.removeEventListener(type, fn, true);
      document.removeEventListener('click', this.onCourse, true);
      document.removeEventListener('keydown', this.onCourse, true);
      this.unsub && this.unsub();
      (this.timers || []).forEach(clearTimeout);
      window.removeEventListener('hashchange', this.onHash);
      this.clear();
    }
  });
})();
