/* Settings UI, shared by the toolbar popup and the full options page. */
const S = globalThis.TSSPlusSettings;

const GROUPS = [
  {
    title: 'Look and feel',
    items: [
      { key: 'theme', label: 'Theme', type: 'select', options: [
        ['default', 'TSS default'], ['auto', 'Match my system'], ['sap_horizon', 'Light'],
        ['sap_horizon_dark', 'Dark'], ['sap_horizon_hcb', 'High contrast (dark)'], ['sap_horizon_hcw', 'High contrast (light)'],
        ['invert', 'Dark (fallback filter)']
      ], help: 'Uses TSS\'s own theme engine. Try the fallback if Dark does not change anything.' },
      { key: 'tritonColors', label: 'UC San Diego colors', help: 'Navy and gold header and buttons.' },
      { key: 'compact', label: 'Compact layout', help: 'Fits more rows on screen.' },
      { key: 'declutter', label: 'Hide things you never use', help: 'TS+ button > "Hide things on this page", then tap.' },
      { key: 'mainCampusMode', label: 'Main campus mode', help: 'Hides the Extended Studies (DES) and UCSD Alumni cards on phones. Turn off if you take DES courses.' },
      { key: 'appGrid', label: 'App grid on phones', help: 'Long link lists become a grid of icons.' },
      { key: 'tidyEmpty', label: 'Shrink empty widgets', help: 'Drops big "No classes" style pictures.' },
      { key: 'compactProfile', label: 'Slim profile bar', help: 'Phones: your name and TSN at the top of the home page; tap for the rest.' },
      { key: 'mergeLinks', label: 'One app grid', help: 'Phones: the useful More Links join TSS Apps, and the More Links card goes away.' },
      { key: 'tidyEnroll', label: 'Tidy enrollment page', help: 'Phones: a class\'s enrollment page gets a big Enroll / Save button, fields in two columns, tap-to-pick boxes for Grading Option and Viewing, and no endless loading dots.' },
      { key: 'readableTimetable', label: 'Timetable as a list', help: 'Phones: My Timetable shows each day under the other, with times, course names, holidays and finals, in place of the cramped 7-column grid.' },
      { key: 'compactTables', label: 'Compact tables on phones', help: 'The extra details under each table row (like in Academic History) sit side by side instead of one per line.' },
      { key: 'compactFilters', label: 'Fewer filters on phones', help: 'Search, required and filled-in filters stay; the rest fold behind "More filters".' },
      { key: 'phoneFit', label: 'Fit pages to phone screens', help: 'Smaller profile photos in page headers, a full-width timetable and full-width fields in forms (like the TEA request).' },
      { key: 'autoHideHeader', label: 'Hide the top bar while scrolling', help: 'On phones, the TSS header slides away as you scroll down and comes back when you scroll up.' },
      { key: 'clock12', label: '12-hour times', help: 'Shows class times like 7:00 PM instead of 19:00.' },
      { key: 'cleanCalendar', label: 'Cleaner calendar', help: 'The home page calendar fills its card, with dots for class days and no grey weekend boxes.' },
      { key: 'textScale', label: 'Text size', type: 'select', options: [[90, '90%'], [100, '100%'], [112, '112%'], [125, '125%'], [140, '140%']] },
      { key: 'focusRings', label: 'Clear keyboard focus', help: 'Bright outline on the focused element when you use a keyboard (computers only).' }
    ]
  },
  {
    title: 'Navigation',
    items: [
      { key: 'palette', label: 'Command palette (Ctrl/⌘+K)', help: 'Type to jump to any page, tile or link.' },
      { key: 'launcher', label: 'Floating TS+ button' },
      { key: 'courseCodeFix', label: 'Smart course search', help: 'Type "cse 12"; TS+ searches "CSE-012".' },
      { key: 'enrollTerms', label: 'Say "Enroll" instead of "Book"', help: 'Swaps SAP\'s booking wording for familiar words.' },
      { key: 'passEnroll', label: 'Enroll from the home page', help: 'Star (wishlist) classes on their enrollment page. When your pass opens, the home page lists them, each with an Enroll button that presses TSS\'s own Enroll / Save for you.' },
      { key: 'backClosesTab', label: 'Back button in new tabs', help: '"Go To Enrollment" opens a new tab, where TSS\'s back button does nothing. TS+ closes that tab instead, taking you back to where you were.' }
    ]
  },
  {
    title: 'Tools',
    items: [
      { key: 'planner', label: 'Class planner', help: 'In My Timetable: your week at a glance, conflict check, .ics export.' },
      { key: 'plannerSync', label: 'Fill the planner from TSS', help: 'Reads your classes from My Timetable and My Courses whenever you open them. Stays on this device.' },
      { key: 'gpa', label: 'GPA and transcript on Academic History', help: 'Fills in term summaries, cumulative GPA and what-if grades, lists courses newest term first, and saves an unofficial transcript PDF.' },
      { key: 'tidyClasses', label: 'Simpler Schedule of Classes', help: 'One line per course, course facts on one line, readable meeting times, and a big enrollment button.' },
      { key: 'rmpRatings', label: 'RateMyProfessors ratings', help: 'A rating next to each instructor; tap it for reviews without leaving TSS. Needs ratemyprofessors.com allowed below.' },
      { key: 'rmpContextMenu', label: 'RateMyProfessors lookup', help: 'Select a name, right click.', needs: 'contextMenus' }
    ]
  },
  {
    title: 'Reliability',
    items: [
      { key: 'keepAlive', label: 'Keep me signed in', help: 'Stops idle timeouts while TSS is open.' },
      { key: 'keepAliveMinutes', label: 'Keep-alive every (minutes)', type: 'number', min: 2, max: 30, dependsOn: 'keepAlive' },
      { key: 'sessionRecovery', label: 'Session recovery', help: 'After a timeout, sign back in and return to the same page.' },
      { key: 'fixStuckPages', label: 'Fix the wrong-page glitch', help: 'Reloads by itself when TSS shows My Home in place of the page it was opening.' },
      { key: 'loadingWatchdog', label: 'Stuck-loading helper', help: 'Offers a reload when TSS spins too long.' },
      { key: 'watchdogSeconds', label: 'Offer reload after (seconds)', type: 'number', min: 10, max: 120, dependsOn: 'loadingWatchdog' },
      { key: 'maintenanceBanner', label: 'Maintenance warning', help: 'TSS is down nightly 11 p.m. to 7 a.m. PT.' },
      { key: 'bookingReminders', label: 'Booking window reminders', needs: 'notifications' }
    ]
  }
];

let settings;

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e && typeof v !== 'string') e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...kids.filter((k) => k != null));
  return e;
}

function renderSettings() {
  const main = document.getElementById('settings');
  main.replaceChildren();
  for (const g of GROUPS) {
    const sec = el('section', { class: 'group' }, el('h2', {}, g.title));
    for (const it of g.items) {
      if (it.dependsOn && !settings[it.dependsOn]) continue;
      if (it.needs && !chrome[it.needs]) continue; // e.g. Firefox for Android
      let control;
      if (it.type === 'select') {
        control = el('select', { 'aria-label': it.label, onchange: (e) => save({ [it.key]: isNaN(e.target.value) ? e.target.value : Number(e.target.value) }) },
          ...it.options.map(([v, l]) => el('option', { value: String(v), selected: String(settings[it.key]) === String(v) }, l)));
      } else if (it.type === 'number') {
        control = el('input', { type: 'number', min: String(it.min), max: String(it.max), value: String(settings[it.key]), 'aria-label': it.label,
          onchange: (e) => save({ [it.key]: Math.min(it.max, Math.max(it.min, Number(e.target.value) || it.min)) }) });
      } else {
        control = el('label', { class: 'switch' },
          el('input', { type: 'checkbox', checked: !!settings[it.key], 'aria-label': it.label, onchange: (e) => save({ [it.key]: e.target.checked }) }),
          el('span'));
      }
      sec.append(el('div', { class: 'opt' }, el('div', { class: 'txt' }, it.label, it.help ? el('small', {}, it.help) : null), control));
    }
    main.append(sec);
  }
}

function fmtWhen(iso) {
  return new Date(iso).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function fmtLeft(ms) {
  const m = Math.round(ms / 60000);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const mm = m % 60;
  return d ? `${d}d ${h}h` : h ? `${h}h ${mm}m` : `${mm} min`;
}

function renderReminders() {
  const ul = document.getElementById('reminders');
  const list = [...(settings.reminders || [])].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  ul.replaceChildren(...list.map((r) => el('li', {},
    el('div', { class: 'grow' }, r.label || 'Booking window', el('small', {}, fmtWhen(r.at), Date.parse(r.at) < Date.now() ? ' (past)' : '')),
    el('button', { 'aria-label': 'Remove', onclick: () => save({ reminders: settings.reminders.filter((x) => x.id !== r.id) }) }, '×'))));

  const next = list.find((r) => Date.parse(r.at) > Date.now());
  const box = document.getElementById('next-window');
  box.hidden = !next;
  if (next) box.replaceChildren(el('div', {}, 'Next: ', el('b', {}, next.label || 'Booking window'), ` in ${fmtLeft(Date.parse(next.at) - Date.now())}`), el('small', {}, fmtWhen(next.at)));
}

async function save(patch) {
  settings = await S.save(patch);
  renderSettings();
  renderReminders();
}

document.getElementById('add-reminder').addEventListener('submit', (e) => {
  e.preventDefault();
  const at = document.getElementById('rem-at').value;
  if (!at) return;
  const label = document.getElementById('rem-label').value.trim();
  save({ reminders: [...(settings.reminders || []), { id: Math.random().toString(36).slice(2, 10), label, at: new Date(at).toISOString() }] });
  e.target.reset();
});

document.getElementById('full').addEventListener('click', (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

if (location.pathname.endsWith('options.html')) document.body.classList.add('full');

// Reminders need desktop notifications, which Firefox for Android lacks.
if (!chrome.notifications) document.getElementById('reminder-group').hidden = true;

// Firefox can install the extension without access to TSS; without it nothing runs.
const ORIGINS = { origins: ['https://tss.ucsd.edu/*', 'https://sis.ucsd.edu/*'] };
const ALL_SITES = { origins: ['<all_urls>'] };
async function checkAccess() {
  const ok = await chrome.permissions.contains(ORIGINS);
  document.getElementById('access').hidden = ok;
}
document.getElementById('grant').addEventListener('click', async () => {
  await chrome.permissions.request(ORIGINS);
  checkAccess();
});
checkAccess();

// Collect mode screenshots (options page only, opened at #screenshots).
const shots = document.getElementById('shots');
if (shots) {
  const showShots = async () => {
    const on = await chrome.permissions.contains(ALL_SITES);
    shots.hidden = !on && location.hash !== '#screenshots';
    document.getElementById('allow-shots').hidden = on;
    document.getElementById('shots-state').textContent = on
      ? 'Screenshots are on. Go back to TSS: collect mode now saves a picture with each page.'
      : '';
  };
  document.getElementById('allow-shots').addEventListener('click', async () => {
    // Must be the first call in the click, or the browser refuses to ask.
    const ok = await chrome.permissions.request(ALL_SITES).catch(() => false);
    await showShots();
    if (!ok) document.getElementById('shots-state').textContent = 'Not allowed. Collect mode keeps saving text only.';
  });
  addEventListener('hashchange', showShots);
  showShots();
}

// RateMyProfessors ratings need ratemyprofessors.com (options page, #ratings).
const ratings = document.getElementById('ratings');
if (ratings) {
  const RMP = { origins: ['https://www.ratemyprofessors.com/*'] };
  const showRatings = async () => {
    const on = await chrome.permissions.contains(RMP);
    document.getElementById('allow-ratings').hidden = on;
    document.getElementById('revoke-ratings').hidden = !on;
    document.getElementById('ratings-state').textContent = on
      ? 'Ratings are on. Go back to TSS: instructors now show their rating.'
      : '';
  };
  document.getElementById('allow-ratings').addEventListener('click', async () => {
    // Must be the first call in the click, or the browser refuses to ask. Firefox
    // also asks to share the page content (instructor names) with that site.
    let ok = false;
    try {
      ok = await chrome.permissions.request(typeof browser !== 'undefined' ? { ...RMP, data_collection: ['websiteContent'] } : RMP);
    } catch (_) {
      ok = await chrome.permissions.request(RMP).catch(() => false);
    }
    await showRatings();
    if (!ok) document.getElementById('ratings-state').textContent = 'Not allowed. TS+ will not contact RateMyProfessors.';
  });
  document.getElementById('revoke-ratings').addEventListener('click', async () => {
    await chrome.permissions.remove(RMP).catch(() => false);
    await chrome.storage.local.remove('rmpCache');
    showRatings();
  });
  showRatings();
}

S.load().then((s) => {
  settings = s;
  renderSettings();
  renderReminders();
});
