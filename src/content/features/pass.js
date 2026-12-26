/*
 * Pass enroll: add classes to your enrollment pass beforehand, then enroll in
 * each with one tap on the home page once the pass opens.
 *
 * - "Add to pass" on a class's enrollment page puts it on TS+'s list (the page's
 *   address, the course, its grading option and the term, in this browser only).
 * - TSS's star beside Enroll / Save is its wishlist, a separate thing: starring or
 *   unstarring never changes TS+'s list. Right after you star a class, TS+ asks
 *   whether to add it to your pass too.
 * - On My Appointment Times, TS+ notes when each pass opens and closes.
 * - On the home page, while a pass is open for a saved class's term (or when
 *   TS+ does not know the pass times yet), a card lists the saved classes, each
 *   with a big Enroll button.
 * - Enroll loads that class's enrollment page out of sight, in a hidden frame,
 *   presses TSS's own "Enroll / Save" there and shows what TSS answered. TS+
 *   never sends anything to TSS itself: it is TSS's page and TSS's button.
 *   If TSS asks something (a dialog with a choice) or the hidden page does not
 *   load, TS+ stops and offers to open the page, where it can press Enroll / Save
 *   for you once it has loaded.
 * - On a full class TSS's Enroll / Save puts you on the waitlist without asking. So the
 *   button here says "Join waitlist" then, and an "Enroll" that finds the class full by
 *   now presses nothing.
 *
 * Seen on the real site (phone): Enroll / Save showed a
 * "Processing your request. Please do not refresh or navigate away." dialog,
 * then the toast "Your booking was successful." about two seconds later; the
 * page then showed Status "Enrolled", Enroll / Save greyed out and a Drop
 * button. No question was asked in between (one lecture, grading option
 * already set). On a full class (Status "Waitlist Active", computer): the same
 * toast, then a warning box, "You are enrolled on the waitlist.", with OK.
 */
(function () {
  const CLASSES = 'passClasses'; // [{ key, hash, code, title, grading, term, termLabel, savedAt, state?, blocked?, full? }]
  const PASSES = 'passTimes'; // [{ term, name, opens, closes }]
  const AUTO = 'passAuto'; // { key, at, waitlist }: press Enroll / Save on this page once it loads (after "Open and enroll")
  const RUN_NAME = 'tssp-pass-run:'; // the hidden frame's window name
  const TIMES_NAME = 'tssp-pass-times:'; // the hidden frame that reads My Appointment Times
  const TIMES_AT = 'passTimesAt'; // { at, ok }: the last time TS+ read the pass times out of sight
  const TIMES_FRESH_MS = 6 * 3600e3; // pass times are read again after this long
  const TIMES_RETRY_MS = 30 * 60e3; // ...or this long after a try that did not work
  const TIMES_WAIT_MS = 60000; // the hidden page has this long to show the passes
  const FOOTER = '.sapUxAPObjectPageFooter, .sapFDynamicPageActualFooterControl, .sapFDynamicPageFooter, .sapMPageFooter, .sapMFooter-CTX, footer';
  const ENROLL_RE = /^(enrol|book(?!mark))/i;
  const DONE_RE = /^(enrolled|wait ?listed|booked|registered)\b/i;
  const doneAs = (status) => (/wait/i.test(status) ? 'waitlisted' : 'enrolled'); // what a DONE_RE status is
  const FULL = 'This class is full now. Nothing was pressed. "Join waitlist" puts you on its waitlist.';
  const BUSY_TEXT = /processing your request|please wait|do not refresh/i;
  const LOAD_MS = 60000; // the page has this long to show Enroll / Save
  const GREY_MS = 10000; // Enroll / Save greyed out this long: TSS is not letting you
  const PRESS_BY_MS = 90000; // a run that has not pressed Enroll / Save by now never will
  const ANSWER_MS = 45000; // TSS has this long to answer after the press...
  const BUSY_MS = 150000; // ...or this long, while it says "Processing your request"
  const STATUS_MS = 2500; // after a success message, the Status field has this long to say "Waitlisted"
  const WORD_MS = 1200; // TSS's second message (the waitlist) comes this soon after its first, at most
  const UNCLEAR_MS = 6000; // after an unclear one, this long to say either
  const STAR_MS = 10000; // a star that fills this soon after you pressed something in the footer is yours, not TSS filling the page
  const ASK_MS = 15000; // "Add it to your pass too?" stays this long
  const FOOT_EVENTS = ['pointerdown', 'keydown'];
  const HELLO_MS = 25000; // no word at all from the hidden page by then: it did not load
  const AUTO_MS = 3 * 60000;
  const LAST_PAGE_MS = 10000; // going from class to class, TSS shows the last one at most this long
  const BUSY_STATES = ['loading', 'grading', 'pressed']; // a run still going
  const RUN_LOCK = 'tssp-enroll'; // one run at a time, whichever TSS tab it is in: no class is pressed twice
  const OTHER_TAB = 'TS+ is still enrolling in another TSS tab. Try again once that is done.';
  const isHome = (hash) => /^#?$/.test(hash) || /^#(Shell-home|YStudent-Overview)(?![\w-])/.test(hash);

  const text = (el) => (el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '');
  /** The words you see on a button. UI5 keeps the tooltip of an icon-only one (TSS's star) inside it as hidden text. */
  const words = (btn) => text(btn.querySelector('.sapMBtnContent')) || (btn.querySelector('.sapUiIcon') ? '' : text(btn));
  const pageKey = (hash) => {
    const m = String(hash || '').match(/\/Detail\/EventPackage\/[^?#]*/);
    return m ? m[0].replace(/\/+$/, '') : '';
  };
  /** On screen, and not an old page TSS keeps hidden in the document. */
  const onScreen = (el) => el.isConnected && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  /** A course code for comparing: "ABC-080" and "ABC 80" are the same. */
  const course = (code) => globalThis.TSSPlusParse.findCourseCode(code) || String(code || '').toUpperCase().replace(/[^A-Z0-9]+/g, '');
  const cleanHash = (hash) => String(hash || '').replace(/^#/, '').replace(/[?&]sap-iapp-state=[^&?]*/g, '');
  // Pacific time, as TSS gives it (a phone set to another time zone would show another day).
  const when = (t) => `${new Date(t).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} PT`;

  /** Presses TSS's own button through UI5 (main-world.js); a plain click when UI5 is not there. */
  function press(btn) {
    if (btn.id) {
      let pressed = false;
      const mark = () => (pressed = true);
      btn.addEventListener('tssplus-pressed', mark, { once: true });
      document.dispatchEvent(new CustomEvent('tssplus:press', { detail: btn.id }));
      btn.removeEventListener('tssplus-pressed', mark);
      if (pressed) return;
    }
    btn.click();
  }

  /** The first sentence of a TSS note ("This section requires department approval to enroll."). */
  const firstSentence = (t) => (String(t || '').match(/^.*?[.!](?=\s|$)/) || [String(t || '')])[0].slice(0, 160).trim();

  /** A grading option as TSS writes it ("Letter Grade", "Pass/No Pass"); '' for what stands there until TSS has filled the page ("Select"). */
  const gradeName = (t) => { const g = String(t || '').replace(/arrow-?down$/i, '').trim(); return /^(select|choose|none|n\/a|-+|\u2013)\b/i.test(g) || !/[a-z]/i.test(g) ? '' : g; };
  /** ...and for comparing. */
  const gradeKey = (t) => gradeName(t).toLowerCase().replace(/[^a-z0-9]+/g, '');

  /** The enrollment page as TS+ reads it: TSS's Enroll / Save button and the header fields. */
  function readPage() {
    const btn = [...document.querySelectorAll('button.sapMBtn')].find((b) => b.closest(FOOTER) && ENROLL_RE.test(text(b)) && onScreen(b)) || null;
    // A class that needs department approval has no Enroll / Save at all (seen on the real site: only the
    // star, and a red note), so the page is also found by its header with a Course field.
    const page = btn ? btn.closest('.sapUxAPObjectPageLayout') || document
      : [...document.querySelectorAll('.sapUxAPObjectPageLayout')].find((op) => onScreen(op) &&
        [...op.querySelectorAll('.sapUxAPObjectPageHeaderContent .sapMLabel')].some((l) => /^course:?$/i.test(text(l))));
    if (!page) return null;
    const head = page.querySelector('.sapUxAPObjectPageHeaderContent') || page.querySelector('.sapUxAPObjectPageHeaderDetails');
    const fields = {};
    if (head) {
      for (const label of head.querySelectorAll('.sapMLabel')) {
        let box = label.parentElement;
        while (box && box !== head && !box.querySelector('.sapMObjStatus, .sapMText')) box = box.parentElement;
        if (!box || box === head) continue;
        const name = text(label).replace(/:$/, '');
        // The value is the status or text beside the label; the change button's icon has text of its own ("arrow-down").
        const value = [...box.querySelectorAll('.sapMObjStatusText, .sapMText')].filter((el) => !label.contains(el)).map(text).filter(Boolean)[0] || '';
        if (!(name in fields)) fields[name] = { value, box };
      }
    }
    const field = (re) => Object.entries(fields).find(([k]) => re.test(k))?.[1];
    const grading = field(/^grading/i);
    const titleEl = page.querySelector('.sapUxAPObjectPageHeaderTitleText, .sapUxAPObjectPageHeaderIdentifierTitle, .sapUxAPObjectPageHeaderContent h2');
    // TSS's red notes on the page ("This section requires department approval to enroll..."), without their hidden "Message Strip Error" label.
    const notes = [...page.querySelectorAll('.sapMMsgStripError, .sapMMsgStripWarning')].map((m) => {
      const c = m.cloneNode(true);
      c.querySelectorAll('.sapUiPseudoInvisibleText, button').forEach((x) => x.remove());
      return text(c);
    }).filter(Boolean);
    const foot = page.querySelector(FOOTER);
    const status = field(/^status$/i)?.value || '';
    const enabled = Boolean(btn) && !btn.classList.contains('sapMBtnDisabled') && !btn.disabled;
    // Full: Status "Waitlist Active" and no Open Seats (seen on the real site). Undefined while the page does not say.
    const seats = field(/^open seats?$/i)?.value || '';
    const full = /^wait ?list active/i.test(status) ? true : /^\d+$/.test(seats) ? Number(seats) === 0 : undefined;
    // Once you are in a class, TSS offers Drop.
    const drop = Boolean(foot) && [...foot.querySelectorAll('button.sapMBtn')].some((b) => /^drop\b/i.test(words(b)) && !b.classList.contains('sapMBtnDisabled') && onScreen(b));
    return {
      btn, head, page, foot, enabled, status, drop, full,
      // 'enrolled' or 'waitlisted' when the page says you are in the class, by its Status field or by offering only Drop.
      inAs: DONE_RE.test(status) ? doneAs(status) : drop && !enabled ? doneAs(status) : '',
      // Which class it is, as far as the page says; not its seats or status, which change.
      sig: [text(titleEl), ...[/^course$/i, /^event package/i, /^academic year/i].map((re) => field(re)?.value || '')].join('|'),
      blockedBy: notes.join(' '),
      code: field(/^course$/i)?.value || '', title: text(titleEl), termLabel: field(/^academic year/i)?.value || '',
      grading: grading ? gradeName(grading.value) : '', hasGrading: Boolean(grading),
      // TSS's arrow beside Grading Option, which opens "Select Grading Option".
      gradingBtn: grading ? [...grading.box.querySelectorAll('button.sapMBtn')].find((b) => !b.classList.contains('sapMBtnDisabled')) : null
    };
  }

  /** Picks an item in a UI5 list through UI5 (main-world.js), as a tap does; true when it went through. */
  function selectItem(list, li) {
    let ok = false;
    const mark = () => (ok = true);
    li.addEventListener('tssplus-selected', mark, { once: true });
    document.dispatchEvent(new CustomEvent('tssplus:select-item', { detail: JSON.stringify({ list: list.id, item: li.id }) }));
    li.removeEventListener('tssplus-selected', mark);
    return ok;
  }

  /** What TSS's icon-only buttons are (main-world.js): { id: { icon, tooltip, toggle, pressed } }. */
  function readButtons(btns) {
    let got = '{}';
    const on = (e) => { got = typeof e.detail === 'string' ? e.detail : '{}'; };
    document.addEventListener('tssplus:buttons', on);
    try {
      document.dispatchEvent(new CustomEvent('tssplus:read-buttons', { detail: JSON.stringify(btns.map((b) => b.id).filter(Boolean)) }));
    } finally {
      document.removeEventListener('tssplus:buttons', on);
    }
    try { return JSON.parse(got) || {}; } catch (_) { return {}; }
  }

  /**
   * The star beside Enroll / Save: TSS's wishlist ("Wishlisted" is a filter in
   * Schedule of Classes). An outline star ("unfavorite") is off, a filled one
   * ("favorite") on. null when there is no star TS+ can read.
   */
  function starOf(p) {
    const bar = p.btn ? p.btn.closest('.sapMTB, .sapMIBar, .sapMBar') || p.btn.closest(FOOTER) : p.foot;
    const btns = bar ? [...bar.querySelectorAll('button.sapMBtn')].filter((b) => b !== p.btn && b.id && !words(b) && !b.classList.contains('sapMTBHiddenElement')) : [];
    if (!btns.length) return null;
    const info = readButtons(btns);
    for (const b of btns) {
      const i = info[b.id];
      if (!i || !(/favou?rite|wish|star/i.test(i.icon) || /wish|favou?rite/i.test(i.tooltip))) continue;
      const on = i.toggle ? i.pressed : /^sap-icon:\/\/favou?rite$/i.test(i.icon) || /remove|un-?wish|unfavou?rite/i.test(i.tooltip);
      return { btn: b, on, info: i };
    }
    return null;
  }

  /**
   * Waits for Enroll / Save on this page, picks the grading option, presses
   * Enroll / Save and reports what TSS says: tell(state, text) with state
   * loading | grading | pressed | enrolled | waitlisted | done | fail | ask |
   * choose | blocked | noload | signin | stopped | unknown.
   *
   * A run belongs to one class (`key`, from its address, and its course `code`): it
   * presses nothing on any other page, and ends when the address leaves the class.
   * `isLast(page)`: is this still the class that was on screen before?
   * `waitlist`: you know it is full and want its waitlist; without that, a full class ends the run as 'full'.
   *
   * TSS shows a grading option on the page but refuses to enroll until one is
   * picked in its "Select Grading Option" dialog ("You must select a valid
   * grading option before enrolling in this course", seen on the real site), so
   * TS+ opens that dialog with TSS's arrow and picks the saved option (or the one
   * the page shows) the way a tap would.
   */
  function runHere(tell, { key, code = '', grading = '', waitlist = false, isLast = () => false }) {
    const { enrollAnswer, answerLost } = globalThis.TSSPlusParse;
    /** What TSS's words after the press come to; '' when they leave it open, as a broken connection does. */
    const verdict = (words) => (answerLost(words) && enrollAnswer(words) === 'fail' ? '' : enrollAnswer(words));
    const started = Date.now();
    let greySince = 0;
    let phase = 'load'; // load -> grading -> picked -> pressed
    let phaseAt = 0;
    let closePressed = false;
    let want = gradeKey(grading);
    let heard = ''; // what TSS has said since the press
    let heardAt = 0;
    const seen = new WeakSet();
    let finished = false;
    const finish = (state, msg) => {
      if (finished) return;
      finished = true;
      clearInterval(timer);
      window.removeEventListener('hashchange', step);
      tell(state, msg);
    };
    const to = (next) => {
      phase = next;
      phaseAt = Date.now();
    };
    // TSS adds its own state to the address when it answers; only the class in it counts.
    const here = () => pageKey(location.hash) === key;
    /** The address left the class: the run is over. */
    const left = () => {
      if (phase !== 'pressed') return finish('stopped', 'The page changed, so TS+ stopped. Nothing was pressed.');
      const says = verdict(heard);
      return says ? finish(says, heard) : finish('unknown', 'The page changed before TSS answered. Check My Courses before trying again.');
    };
    /** Every press goes through here. */
    const pressHere = (btn) => (here() ? press(btn) : left());
    /** This class's page; null while the page TSS showed before it is still up. */
    const myPage = () => {
      const p = readPage();
      return p && !isLast(p) && (!code || course(p.code) === course(code)) ? p : null;
    };
    const gradingDialog = () => {
      const list = document.getElementById('gradingScaleSelectList') ||
        [...document.querySelectorAll('.sapMDialog .sapMList')].find((l) => /grading/i.test(text(l.closest('.sapMDialog').querySelector('.sapMDialogTitle'))));
      const dialog = list && list.closest('.sapMDialog');
      return dialog && onScreen(dialog) ? { list, dialog } : null;
    };
    const processing = () => [...document.querySelectorAll('.sapMDialog')].some((d) => onScreen(d) && BUSY_TEXT.test(text(d)));
    /**
     * What TSS has said. Before the press only a refusal or a dialog counts (a hold, a
     * closed pass). After it, the page's Status field is the proof; without it, only
     * plain words are ("Your booking was successful."), and unclear ones are 'unknown'.
     */
    const answers = () => {
      const said = [];
      for (const t of document.querySelectorAll('.sapMMessageToast')) {
        if (seen.has(t) || !text(t)) continue;
        seen.add(t);
        said.push(text(t));
      }
      for (const d of document.querySelectorAll('.sapMDialog, [role="alertdialog"]')) {
        if (seen.has(d) || !onScreen(d) || d.classList.contains('sapMBusyDialog') || d.closest('#tssplus-root')) continue;
        if (d.querySelector('#gradingScaleSelectList')) continue; // the grading picker is TS+'s own step
        const msg = (text(d.querySelector('.sapMDialogScrollCont, .sapMDialogSection, .sapMMsgBoxText') || d) || text(d)).replace(/([.!?])(?=[A-Z][a-z])/g, '$1 '); // two messages in one box
        if (!msg || BUSY_TEXT.test(msg)) continue;
        seen.add(d);
        const cls = d.className + ' ' + [...d.querySelectorAll('.sapUiIcon')].map((i) => i.getAttribute('data-sap-ui-icon-content') || '').join('');
        if (/grading option/i.test(msg) && /select|valid/i.test(msg)) return finish('choose', msg);
        if (phase === 'pressed' && answerLost(msg)) { // it may have gone through: the Status field gets a moment to say
          said.push(msg);
          continue;
        }
        if (/Error|Warning/.test(cls)) {
          // After the press TSS also warns about what did go through: "You are enrolled on the waitlist."
          const went = phase === 'pressed' && [heard, ...said, msg].some((m) => /^(enrolled|waitlisted)$/.test(verdict(m)));
          if (!went) return finish('fail', msg);
          said.push(msg);
          continue;
        }
        const choices = [...d.querySelectorAll('button')].filter(words).length;
        if (msg.includes('?') || choices > 1 || (phase !== 'pressed' && enrollAnswer(msg) !== 'fail')) return finish('ask', msg);
        said.push(msg);
      }
      if (phase !== 'pressed') {
        const no = said.find((m) => enrollAnswer(m) === 'fail');
        return no ? finish('fail', no) : null;
      }
      for (const m of said) {
        if (heard.includes(m)) continue;
        heard = `${heard} ${m}`.trim();
        heardAt = Date.now();
      }
      const p = here() ? myPage() : null;
      const says = verdict(heard);
      const waited = Date.now() - heardAt;
      if (p && DONE_RE.test(p.status)) {
        // "Enrolled", with the word about the waitlist still to come or already said.
        if (doneAs(p.status) === 'enrolled' && heard && waited < WORD_MS) return null;
        return finish(says === 'waitlisted' ? says : doneAs(p.status), heard || `Status: ${p.status}`);
      }
      if (!heard) return null;
      if (says === 'fail') return finish('fail', heard);
      if (says && waited > STATUS_MS) return finish(says, heard);
      if (!says && waited > UNCLEAR_MS) return finish('unknown', `${heard.replace(/[^.!?]$/, '$&.')} Check My Courses to see if you are enrolled.`);
      return null;
    };
    const pressEnroll = (p) => {
      if (!here()) return left();
      if (p.full && !waitlist) return finish('full', FULL);
      to('pressed');
      tell('pressed', '');
      return press(p.btn);
    };
    const step = () => {
      if (finished) return;
      if (!/(^|\.)tss\.ucsd\.edu$/.test(location.hostname)) return finish('signin', 'TSS wants you to sign in again.');
      const since = Date.now() - phaseAt;
      if (phase === 'pressed') {
        answers();
        if (finished) return;
        if (!here()) return left();
        if (!heard && since > (processing() ? BUSY_MS : ANSWER_MS)) finish('unknown', 'TSS did not answer in time. Check My Courses before trying again.');
        return;
      }
      if (!here()) return left();
      if (Date.now() - started > PRESS_BY_MS) return finish('noload', 'TSS took too long, so TS+ stopped. Nothing was pressed.');
      const p = myPage();
      if (phase === 'grading') {
        const g = gradingDialog();
        const items = g ? [...g.list.querySelectorAll('li.sapMLIB')].filter((li) => li.id && !li.classList.contains('sapMListNoData') && text(li)) : [];
        if (!items.length) {
          if (since > 12000) finish('choose', g ? 'TSS showed no grading options. Open the page and pick one.' : 'TSS\'s grading options did not open. Open the page and pick one.');
          return;
        }
        const pick = items.find((li) => gradeKey(text(li)) === want) || items.find((li) => want && gradeKey(text(li)).startsWith(want)) || (items.length === 1 ? items[0] : null);
        if (!pick) return finish('choose', `Pick a grading option on the page (${items.map(text).join(', ')}).`);
        if (!selectItem(g.list, pick)) return finish('choose', 'TS+ could not pick the grading option. Open the page and pick it.');
        to('picked');
        return;
      }
      if (phase === 'picked') {
        const g = gradingDialog();
        if (g) {
          // TSS may close its picker by itself once you pick; if not, close it with its own button.
          if (since > 800 && !closePressed) {
            const btns = [...g.dialog.querySelectorAll('footer button.sapMBtn, .sapMDialogFooter button.sapMBtn')].filter((b) => !b.classList.contains('sapMBtnDisabled') && onScreen(b));
            const btn = btns.find((b) => /^(ok|select|confirm|save|apply|done)$/i.test(words(b))) || btns.find((b) => /^(close|cancel)$/i.test(words(b)));
            if (btn) pressHere(btn);
            closePressed = true;
          }
          if (since > 6000) finish('choose', 'TSS\'s grading picker did not close. Open the page and check it.');
          return;
        }
        if (since < 400) return; // let TSS update the page
        answers(); // TSS may say something about the pick
        if (finished) return;
        if (!p || !p.enabled) {
          if (since > GREY_MS) finish('blocked', (p && p.blockedBy) || 'Enroll / Save is greyed out on TSS\'s page.');
          return;
        }
        return pressEnroll(p);
      }
      // phase 'load'
      if (!p) {
        if (Date.now() - started > LOAD_MS) finish('noload', 'The enrollment page did not load.');
        return;
      }
      if (p.inAs) return finish(p.inAs === 'waitlisted' ? 'waitlisted' : 'done', `Already ${DONE_RE.test(p.status) ? p.status.toLowerCase() : p.inAs === 'waitlisted' ? 'on the waitlist' : 'enrolled'}.`);
      if (!p.enabled) {
        greySince = greySince || Date.now();
        const waited = Date.now() - greySince;
        // No Enroll / Save and a red note from TSS (a class needing department approval): TSS's note says why.
        if (!p.btn && p.blockedBy && waited > 3000) return finish('blocked', p.blockedBy);
        if (waited > GREY_MS) {
          finish('blocked', p.blockedBy || (p.btn ? 'Enroll / Save is greyed out on TSS\'s page.' : 'TSS does not offer Enroll / Save for this class yet.'));
        }
        return;
      }
      answers(); // something TSS said while loading (a hold, a closed pass)
      if (finished) return;
      if (p.full && !waitlist) return finish('full', FULL);
      if (p.gradingBtn) {
        want = want || gradeKey(p.grading);
        to('grading');
        tell('grading', '');
        pressHere(p.gradingBtn);
        return;
      }
      pressEnroll(p);
    };
    const timer = setInterval(step, 250);
    window.addEventListener('hashchange', step);
    tell('loading', '');
    return () => finish('stopped', '');
  }

  /** My Appointment Times as TS+ reads it: the term in its filter and each pass's times; null elsewhere. */
  function findPasses(parse) {
    const input = (re) => [...document.querySelectorAll('input')].find((i) => re.test(i.id))?.value || '';
    const term = parse.termKey(input(/academicYea/i), input(/academicSes/i));
    if (!term) return null;
    const found = [];
    for (const nameEl of [...document.querySelectorAll('[id*="--ay-__clone"]')].filter((el) => !el.querySelector('[id*="--ay-__clone"]'))) {
      let box = nameEl.parentElement;
      while (box && !box.querySelector('[id*="--bd-__clone"]')) box = box.parentElement;
      if (!box || box.querySelectorAll('[id*="--ay-__clone"]:not(:has([id*="--ay-__clone"]))').length !== 1) continue;
      const opens = parse.pacificTime(text(box.querySelector('[id*="--bd-__clone"]')));
      const closes = parse.pacificTime(text(box.querySelector('[id*="--ed-__clone"]')));
      if (!isNaN(opens) && !isNaN(closes)) found.push({ term, name: text(nameEl), opens, closes });
    }
    return { term, found };
  }

  TSSPlus.register({
    name: 'pass',
    setting: 'passEnroll',
    start(ctx) {
      this.ctx = ctx;
      // Inside the hidden frame: do the one job and nothing else.
      if (!ctx.isTop) {
        if (window.name.startsWith(RUN_NAME)) this.runner();
        else if (window.name.startsWith(TIMES_NAME)) this.timesRunner();
        return;
      }
      this.classes = [];
      this.stored = [];
      this.pending = [];
      this.passes = [];
      this.runs = new Map(); // key -> { state, text }
      this.queue = [];
      this.load();
      this.onStore = (changes, area) => {
        if (area === 'local' && (changes[CLASSES] || changes[PASSES])) this.load();
      };
      chrome.storage.onChanged.addListener(this.onStore);
      this.run = () => this.apply();
      this.unsub = ctx.onMutations(this.run);
      this.timer = setInterval(this.run, 15000); // a pass can open while the page is up
      this.onHash = (e) => {
        const from = pageKey(new URL(e.oldURL).hash);
        const to = pageKey(location.hash);
        if (from === to) return; // the same class, with TSS's own state added to the address
        this.autoChecked = null; // "Open and enroll" counts once per visit to the page...
        if (from) ctx.store.get(AUTO, null).then((auto) => auto && auto.key === from && ctx.store.set(AUTO, null)); // ...and leaving calls it off
      };
      window.addEventListener('hashchange', this.onHash);
      window.addEventListener('hashchange', this.run);
      this.onFoot = (e) => { if (e.target.closest?.(FOOTER)) this.footAt = Date.now(); };
      FOOT_EVENTS.forEach((t) => window.addEventListener(t, this.onFoot, { capture: true, passive: true }));
      ctx.onReady(this.run);
    },
    stop() {
      if (this.stopRun) this.stopRun();
      if (!this.ctx.isTop) return;
      this.autoBusy = false;
      chrome.storage.onChanged.removeListener(this.onStore);
      this.unsub && this.unsub();
      clearInterval(this.timer);
      window.removeEventListener('hashchange', this.run);
      window.removeEventListener('hashchange', this.onHash);
      FOOT_EVENTS.forEach((t) => window.removeEventListener(t, this.onFoot, true));
      this.closeAsk();
      if (this.current) this.current.end();
      if (this.timesFrame) this.timesFrame.remove();
      this.timesFrame = null;
      this.current = null;
      document.querySelectorAll('.tssp-pass-card, .tssp-pass-save').forEach((el) => el.remove());
    },
    update() {
      this.apply();
    },

    /**
     * Straight from one class to another, TSS shows the last one, star and all, until it has the
     * next one's data. The address changes first, and the browser tells of it later than that, so
     * this goes by what was on screen under the last address.
     */
    seePage(key, p) {
      if (!this.at || this.at.key !== key) {
        this.last = this.at && this.at.sig ? { sig: this.at.sig, until: Date.now() + LAST_PAGE_MS } : null;
        this.at = { key, sig: '' };
        this.footAt = 0; // what you pressed there says nothing about this class's star
      }
      if (p && p.code && !this.isLast(p)) this.at.sig = p.sig;
    },
    isLast(p) {
      return Boolean(this.last && p.sig === this.last.sig && Date.now() < this.last.until);
    },

    async load() {
      this.stored = await this.ctx.store.get(CLASSES, []);
      this.withPending();
      this.passes = await this.ctx.store.get(PASSES, []);
      this.loaded = true;
      this.apply();
    },
    /** The classes as stored, with the changes still on their way there: reading them again must not undo what you just did. */
    withPending() {
      this.classes = this.pending.reduce((list, change) => change(list), this.stored);
    },
    /** Changes the saved classes with `change` (a list in, a list out; the same when done twice). It shows at once, and goes back if it cannot be stored. */
    saveClasses(change) {
      this.pending.push(change);
      this.classes = change(this.classes);
      const over = (list) => {
        this.pending.splice(this.pending.indexOf(change), 1);
        if (list) this.stored = list;
        this.withPending();
        this.run();
      };
      this.ctx.store.change(CLASSES, [], change).then(over, () => over());
      Promise.resolve().then(this.run);
    },

    apply() {
      if (!this.running || !this.loaded || !document.body) return; // running: core.js, false once the setting is off
      const hash = location.hash;
      if (/^#YStudent-apptTimes/i.test(hash)) this.readPasses();
      else this.refreshPasses();
      if (this.asking && this.asking.key !== pageKey(hash)) this.closeAsk();
      if (pageKey(hash)) this.enrollPage(hash);
      else document.querySelectorAll('.tssp-pass-save').forEach((el) => el.remove());
      if (isHome(hash) && !pageKey(hash)) this.homeCard();
      else document.querySelectorAll('.tssp-pass-card').forEach((el) => el.remove());
    },

    // ---------- My Appointment Times: when each pass opens and closes ----------

    readPasses() {
      const r = findPasses(this.ctx.parse);
      if (r && r.found.length) this.mergePasses(r.term, r.found);
    },
    mergePasses(term, found) {
      this.ctx.store.set(TIMES_AT, { at: Date.now(), ok: true });
      const merge = (passes) => [...passes.filter((p) => p.term !== term), ...found];
      const next = merge(this.passes);
      if (JSON.stringify(next) === JSON.stringify(this.passes)) return;
      this.passes = next;
      this.sig = null;
      this.ctx.store.change(PASSES, [], merge);
    },

    /**
     * Reads the pass times out of sight, so you never have to open My Appointment
     * Times: TSS's page in a hidden frame, as for Enroll, while there are saved
     * classes and the times are unknown for their term or six hours old. The page
     * shows the current term (its filter's first choice).
     */
    async refreshPasses() {
      if (this.timesFrame || this.timesChecking || this.current || !this.classes.length || /^#YStudent-apptTimes/i.test(location.hash)) return;
      if (performance.now() < 4000 || this.ctx.cutOff()) return; // let TSS finish loading first
      this.timesChecking = true;
      try {
        const now = Date.now();
        const last = await this.ctx.store.get(TIMES_AT, null);
        const unknown = this.classes.some((c) => c.term && !this.passes.some((p) => p.term === c.term));
        // Read again after six hours; sooner (half an hour) after a try that failed or left a saved class's term unknown.
        const wait = !last ? 0 : last.ok && !unknown ? TIMES_FRESH_MS : TIMES_RETRY_MS;
        if (last && now - last.at < wait) return;
        await this.ctx.store.set(TIMES_AT, { at: now, ok: false }); // one try at a time, across tabs too
      } finally {
        this.timesChecking = false;
      }
      if (this.timesFrame) return;
      const id = this.ctx.uid();
      const frame = this.ctx.h('iframe', { name: TIMES_NAME + id, title: 'TS+ reading pass times', 'aria-hidden': 'true', tabindex: '-1', class: 'tssp-pass-frame',
        src: `${location.origin}${location.pathname}${location.search}#YStudent-apptTimes` });
      const done = () => {
        clearTimeout(limit);
        window.removeEventListener('message', onMsg);
        setTimeout(() => frame.remove(), 500);
        this.timesFrame = null;
        this.apply();
      };
      const onMsg = (e) => {
        if (e.source !== frame.contentWindow || !e.data || e.data.tsspTimes !== id) return;
        if (e.data.term && Array.isArray(e.data.found) && e.data.found.length) this.mergePasses(e.data.term, e.data.found);
        done();
      };
      const limit = setTimeout(done, TIMES_WAIT_MS);
      window.addEventListener('message', onMsg);
      this.timesFrame = frame;
      this.sig = null;
      document.body.append(frame);
    },

    /** Inside the hidden My Appointment Times frame: send the passes back once TSS shows them. */
    timesRunner() {
      const id = window.name.slice(TIMES_NAME.length);
      const tell = (data) => {
        try {
          window.parent.postMessage({ tsspTimes: id, ...data }, 'https://tss.ucsd.edu');
        } catch (_) {
          /* the page that asked is gone */
        }
      };
      const started = Date.now();
      const timer = setInterval(() => {
        const r = /(^|\.)tss\.ucsd\.edu$/.test(location.hostname) ? findPasses(this.ctx.parse) : null;
        if (r && r.found.length) {
          clearInterval(timer);
          // A moment more, in case TSS is still adding passes.
          setTimeout(() => tell(findPasses(this.ctx.parse) || r), 800);
        } else if (Date.now() - started > TIMES_WAIT_MS - 5000 || !/(^|\.)tss\.ucsd\.edu$/.test(location.hostname)) {
          clearInterval(timer);
          tell({ found: [] });
        }
      }, 500);
      this.stopRun = () => clearInterval(timer);
    },

    // ---------- The enrollment page: "Save for my pass" ----------

    enrollPage(hash) {
      const p = readPage();
      const key = pageKey(hash);
      this.seePage(key, p);
      const old = document.querySelector('.tssp-pass-save');
      if (!p || !p.head) return old && old.remove();
      this.autoEnroll(key);
      if (this.isLast(p)) return old && old.remove();
      if (!p.code) return old && old.remove(); // TSS is still filling the page
      const saved = this.classes.find((c) => c.key === key);
      if (p.inAs) {
        this.closeAsk();
        // Enrolled (or waitlisted) since it was saved: remember it, so the home card says so.
        const as = p.inAs;
        if (saved && saved.state !== as) this.saveClasses((list) => list.map((c) => (c.key === key ? { ...c, state: as } : c)));
        return old && old.remove();
      }
      // Dropped since: TSS offers Enroll / Save again, so the home card does too.
      if (saved && saved.state && p.enabled && !p.drop && course(p.code) === course(saved.code)) {
        this.runs.delete(key);
        return this.saveClasses((list) => list.map((c) => (c.key === key ? { ...c, state: '' } : c)));
      }
      // What keeps you from enrolling (department approval...), kept up to date on each visit for the home card.
      const blocked = firstSentence(p.btn ? '' : p.blockedBy);
      if (saved && (saved.blocked || '') !== blocked && p.code) {
        return this.saveClasses((list) => list.map((c) => (c.key === key ? { ...c, blocked } : c)));
      }
      // Full, or not any more: what the button on the home page does.
      if (saved && p.full !== undefined && Boolean(saved.full) !== p.full) {
        return this.saveClasses((list) => list.map((c) => (c.key === key ? { ...c, full: p.full } : c)));
      }
      // Saved while TSS was still filling the page, without its grading option: now it is there.
      if (saved && !gradeName(saved.grading) && p.grading) {
        return this.saveClasses((list) => list.map((c) => (c.key === key ? { ...c, grading: p.grading } : c)));
      }
      this.watchStar(key, hash, p, saved);
      const term = this.ctx.parse.termKey(p.termLabel);
      const pass = this.ctx.parse.passFor(this.passes, term);
      const sig = `${key}|${Boolean(saved)}|${blocked}|${p.full}|${pass.next ? pass.next.opens : ''}|${pass.open ? 1 : 0}|${pass.known}`;
      if (old && old.dataset.sig === sig && p.head.contains(old)) return;
      const { h } = this.ctx;
      const where = (pass.open ? 'on your home page now: your pass is open.'
        : pass.next ? `on your home page when your pass opens, ${when(pass.next.opens)}.`
          : 'on your home page.') +
        (blocked ? ' TSS does not offer Enroll / Save here yet (see its note); Enroll on the home page works once it does.' : p.full ? ' It is full now, so the button there says "Join waitlist".' : '');
      const note = saved ? `It is ${where}` : `${this.ctx.isTouch() ? 'One tap' : 'One click'} to ${p.full ? 'join its waitlist (it is full now)' : 'enroll'} from your home page when your pass opens.`;
      const el = h('div', { class: 'tssp-pass-save', 'data-sig': sig },
        saved
          ? h('div', { class: 'tssp-pass-saved' }, h('span', { class: 'tssp-pass-tick', 'aria-hidden': 'true' }), 'Added to pass')
          : h('button', { type: 'button', class: 'tssp-pass-savebtn', onclick: () => this.save(key, hash) }, 'Add to pass'),
        saved ? h('button', { type: 'button', class: 'tssp-pass-link', onclick: () => this.remove(key) }, 'Remove') : null,
        h('div', { class: 'tssp-pass-note' }, note));
      if (old) old.replaceWith(el);
      else p.head.append(el);
    },

    /**
     * TSS's star is its wishlist, and only that: it changes nothing on TS+'s list. Right after you star a
     * class that is not on the list, TS+ asks once whether to add it. Only after you, not TSS while it fills the page.
     */
    watchStar(key, hash, p, saved) {
      const star = starOf(p);
      const was = this.starSeen && this.starSeen.key === key ? this.starSeen.on : null;
      if (star) this.starSeen = { key, on: star.on };
      if (saved || (star && !star.on)) return this.closeAsk();
      if (!star || was !== false || Date.now() - (this.footAt || 0) > STAR_MS) return;
      this.closeAsk();
      this.asking = { key, close: this.ctx.toast(`${p.code} is on your wishlist. Add it to your pass too?`, {
        id: 'pass-ask',
        timeout: ASK_MS,
        actions: [
          { label: 'Add to pass', primary: true, run: () => pageKey(location.hash) === key && this.save(key, hash) },
          { label: 'Not now' }
        ]
      }) };
    },
    closeAsk() {
      if (this.asking) this.asking.close();
      this.asking = null;
    },

    save(key, hash) {
      const p = readPage();
      if (!p) return;
      const item = { key, hash: cleanHash(hash), code: p.code, title: p.title, grading: p.grading, blocked: firstSentence(p.btn ? '' : p.blockedBy), full: Boolean(p.full),
        termLabel: p.termLabel, term: this.ctx.parse.termKey(p.termLabel), savedAt: Date.now() };
      this.saveClasses((list) => [...list.filter((c) => c.key !== key), item]);
    },
    /** Takes a class off the list. */
    remove(key) {
      this.runs.delete(key);
      this.saveClasses((list) => list.filter((c) => c.key !== key));
    },

    /** After "Open and enroll": press Enroll / Save on this page once, as soon as it is ready. */
    async autoEnroll(key) {
      if (this.autoBusy || this.autoChecked === key || this.ctx.cutOff()) return; // cut off, it could not note that it pressed
      this.autoBusy = true;
      this.autoChecked = key;
      const auto = await this.ctx.store.get(AUTO, null);
      if (!auto || auto.key !== key || Date.now() - auto.at > AUTO_MS) { this.autoBusy = false; return; }
      await this.ctx.store.set(AUTO, null);
      const item = this.classes.find((c) => c.key === key) || {};
      const over = (state, msg) => {
        this.stopRun = null;
        this.autoBusy = false;
        this.finish(item, state, msg);
      };
      this.ctx.oneTab(RUN_LOCK, () => new Promise((done) => {
        if (!this.autoBusy) return done(); // turned off while waiting
        this.stopRun = runHere((state, msg) => {
          if (BUSY_STATES.includes(state)) return;
          over(state, msg);
          done();
        }, { key, code: item.code, grading: item.grading, waitlist: Boolean(auto.waitlist), isLast: (p) => this.isLast(p) });
      }), { ms: PRESS_BY_MS, run: () => over('fail', OTHER_TAB) });
    },

    // ---------- The home page card ----------

    shown() {
      const now = Date.now();
      return this.classes.filter((c) => {
        if (this.runs.has(c.key)) return true;
        const pass = this.ctx.parse.passFor(this.passes, c.term, now);
        return pass.open || !pass.known;
      });
    },

    homeCard() {
      const layout = document.querySelector('.sapUshellEasyScanLayout');
      const old = document.querySelector('.tssp-pass-card');
      const list = layout ? this.shown() : [];
      if (!list.length) return old && old.remove();
      const flow = document.documentElement.classList.contains('tssp-ovpflow');
      const inner = layout.querySelector('.sapUshellEasyScanLayoutInner');
      const parent = flow && inner ? inner : layout.parentElement;
      const before = flow && inner ? inner.firstElementChild : layout;
      const pass = list.map((c) => this.ctx.parse.passFor(this.passes, c.term).open).find(Boolean);
      const sig = JSON.stringify([list, [...this.runs], pass, !pass && Boolean(this.timesFrame)]);
      const place = (card) => {
        if (before && before !== card && before.parentElement === parent) parent.insertBefore(card, before);
        else parent.prepend(card);
        if (!flow) setTimeout(this.run, 300); // home.js is about to lay the page out
      };
      // Nothing new on it: the card stays as it is, also under your finger.
      if (old && this.sig === sig) return old.parentElement === parent ? undefined : place(old);
      this.sig = sig;
      const { h } = this.ctx;
      const card = h('section', { class: 'tssp-pass-card', 'aria-label': 'Enroll for your pass' },
        h('div', { class: 'tssp-pass-head' },
          h('div', { class: 'tssp-pass-title' }, pass ? 'Your pass is open' : 'Saved for your pass'),
          h('div', { class: 'tssp-pass-sub' }, pass ? `${pass.name}, closes ${when(pass.closes)}`
            : this.timesFrame ? 'Checking your pass times...'
              : ['TS+ could not read your pass times. ', h('button', { type: 'button', class: 'tssp-pass-link', onclick: () => { location.hash = '#YStudent-apptTimes'; } }, 'Open My Appointment Times')])),
        list.map((c) => this.row(c)));
      if (old) old.remove();
      place(card);
    },

    row(c) {
      const { h } = this.ctx;
      const run = this.runs.get(c.key);
      const state = run ? run.state : ['enrolled', 'waitlisted'].includes(c.state) ? c.state : '';
      const busy = ['queued', ...BUSY_STATES].includes(state);
      const ok = ['enrolled', 'waitlisted', 'done'].includes(state);
      // TSS asked something, wants a grading option picked or a new sign-in, or its answer is unknown:
      // trying again out of sight would not help, so the big button opens the page.
      const openPress = state === 'ask';
      const openOnly = ['choose', 'signin', 'unknown'].includes(state);
      const retry = ['fail', 'blocked', 'noload', 'noframe', 'stopped'].includes(state);
      const label = { queued: 'Waiting...', loading: 'Opening...', grading: c.full ? 'Joining...' : 'Enrolling...', pressed: c.full ? 'Joining...' : 'Enrolling...', waitlisted: 'Waitlisted' }[state] ||
        (ok ? 'Enrolled' : openPress || openOnly ? 'Open' : retry ? 'Try again' : c.full ? 'Join waitlist' : 'Enroll');
      const said = run && run.text;
      const grade = gradeName(c.grading);
      return h('div', { class: 'tssp-pass-row', 'data-state': state || 'ready' },
        h('div', { class: 'tssp-pass-info' },
          h('div', { class: 'tssp-pass-code' }, c.code || 'Class', grade ? h('span', { class: 'tssp-pass-meta' }, ` \u00b7 ${grade}`) : null),
          c.title ? h('div', { class: 'tssp-pass-name' }, c.title) : null),
        h('button', { type: 'button', class: 'tssp-pass-go', disabled: busy || ok, 'aria-busy': String(busy),
          onclick: () => (openPress || openOnly ? this.open(c, openPress) : this.enroll(c)) },
        busy ? h('span', { class: 'tssp-pass-spin', 'aria-hidden': 'true' }) : null, label),
        said ? h('div', { class: 'tssp-pass-said', role: 'status' }, said)
          : c.blocked && !ok ? h('div', { class: 'tssp-pass-blocked' }, `Last checked: ${c.blocked}`)
            : c.full && !ok && !busy ? h('div', { class: 'tssp-pass-blocked' }, 'Full when last checked, so this puts you on the waitlist.') : null,
        h('div', { class: 'tssp-pass-links' },
          retry ? h('button', { type: 'button', class: 'tssp-pass-link', onclick: () => this.open(c, true) }, 'Open and enroll') : null,
          busy ? null : h('button', { type: 'button', class: 'tssp-pass-link', onclick: () => this.remove(c.key) }, ok ? 'Done' : 'Remove')));
    },

    /** Opens the class's enrollment page in this tab; with `andPress`, TS+ presses Enroll / Save there once it loads. */
    async open(c, andPress) {
      if (andPress) await this.ctx.store.set(AUTO, { key: c.key, at: Date.now(), waitlist: Boolean(c.full) }); // full as the button said it, not as the page is about to
      this.runs.delete(c.key);
      location.hash = c.hash;
    },

    setRun(key, state, msg) {
      this.runs.set(key, { state, text: msg || '' });
      this.sig = null;
      this.apply();
    },

    enroll(c) {
      if (this.runs.has(c.key) && ['queued', ...BUSY_STATES].includes(this.runs.get(c.key).state)) return;
      if (this.ctx.cutOff()) return this.setRun(c.key, 'stopped', 'TS+ was updated. Nothing was pressed. Reload this page, then try again.');
      if (!navigator.onLine) return this.setRun(c.key, 'noload', 'You are offline. Nothing was pressed. Try again once you are back online.');
      this.queue.push(c);
      this.setRun(c.key, 'queued');
      this.next();
    },

    /** One class at a time: each in its own hidden frame, removed once TSS has answered. */
    next() {
      if (this.current || !this.queue.length) return;
      const c = this.queue.shift();
      const run = { end() {} };
      this.current = run;
      const over = (state, msg) => {
        this.current = null;
        this.finish(c, state, msg);
        this.next();
      };
      this.ctx.oneTab(RUN_LOCK, () => new Promise((free) => {
        if (this.current !== run) return free(); // turned off while waiting
        const id = this.ctx.uid();
        // The frame's name carries the job: which run it is, the class, the grading option to pick, and whether its waitlist will do.
        const frame = this.ctx.h('iframe', { name: RUN_NAME + [id, c.key, c.code || '', c.grading || '', c.full ? 'waitlist' : ''].map(encodeURIComponent).join('|'),
          title: 'TS+ enrolling', 'aria-hidden': 'true', tabindex: '-1', class: 'tssp-pass-frame',
          src: `${location.origin}${location.pathname}${location.search}#${c.hash}` });
        run.end = (keepMs) => {
          clearTimeout(limit);
          window.removeEventListener('message', onMsg);
          if (keepMs) setTimeout(() => frame.remove(), keepMs);
          else frame.remove();
          free();
        };
        // The hidden page went quiet: it goes at once, so it cannot press anything after this.
        const giveUp = (state, msg) => {
          run.end();
          over(state, msg);
        };
        const onMsg = (e) => {
          if (e.source !== frame.contentWindow || !e.data || e.data.tsspPass !== id) return;
          const { state, text: msg } = e.data;
          if (BUSY_STATES.includes(state)) {
            // The run keeps its own time limits (PRESS_BY_MS, BUSY_MS). These are longer, for a page that is gone.
            clearTimeout(limit);
            limit = setTimeout(giveUp, (state === 'pressed' ? BUSY_MS : PRESS_BY_MS) + 10000, 'unknown', 'TSS did not answer in time. Check My Courses before trying again.');
            this.setRun(c.key, state, '');
          } else {
            run.end(1500);
            over(state, msg);
          }
        };
        window.addEventListener('message', onMsg);
        let limit = setTimeout(giveUp, HELLO_MS, 'noframe', 'TS+ could not open the page in the background. Your connection may be down, or TSS wants you to sign in again. Nothing was pressed.');
        this.setRun(c.key, 'loading', '');
        document.body.append(frame);
      }), { ms: PRESS_BY_MS, run: () => this.current === run && over('fail', OTHER_TAB) });
    },

    finish(c, state, msg) {
      const ok = ['enrolled', 'waitlisted', 'done'].includes(state);
      if (ok && c.key) this.saveClasses((list) => list.map((x) => (x.key === c.key ? { ...x, state: state === 'waitlisted' ? state : 'enrolled' } : x)));
      if (state === 'full' && c.key) this.saveClasses((list) => list.map((x) => (x.key === c.key ? { ...x, full: true } : x)));
      if (c.key) this.setRun(c.key, state, msg);
      const card = document.querySelector('.tssp-pass-card');
      if (!card || !this.ctx.isVisible(card)) {
        const name = c.code || 'Your class';
        this.ctx.toast(ok ? `${name}: ${msg || 'enrolled'}` : `${name}: ${msg || 'not enrolled'}`, { id: `pass-${c.key}`, timeout: ok ? 6000 : 0 });
      }
    },

    // ---------- Inside the hidden frame ----------

    runner() {
      const [id, key, code, grading, waitlist] = window.name.slice(RUN_NAME.length).split('|').map(decodeURIComponent);
      const tell = (state, msg) => {
        try {
          window.parent.postMessage({ tsspPass: id, state, text: msg || '' }, 'https://tss.ucsd.edu');
        } catch (_) {
          /* the home page is gone */
        }
      };
      this.ctx.onReady(() => {
        this.stopRun = runHere(tell, { key, code, grading, waitlist: waitlist === 'waitlist' });
      });
    }
  });
})();
