/* Settings UI, shared by the toolbar popup and the full options page. */
const S = globalThis.TSSPlusSettings;

// Everything else in TS+ is always on.
const ITEMS = [
  { key: 'theme', label: 'Theme', options: [
    ['default', 'TSS default'], ['auto', 'Match my system'], ['sap_horizon', 'Light'],
    ['sap_horizon_dark', 'Dark'], ['sap_horizon_hcb', 'High contrast (dark)'], ['sap_horizon_hcw', 'High contrast (light)']
  ] },
  { key: 'textScale', label: 'Text size', options: [[90, '90%'], [100, '100%'], [112, '112%'], [125, '125%'], [140, '140%']] },
  { key: 'mainCampusMode', label: 'Main campus mode', help: 'Hides the Extended Studies (DES) and UCSD Alumni cards. Turn off if you take DES courses.' },
  { key: 'passEnroll', label: 'Enroll from the home page', help: 'Star classes on their enrollment page. When your pass opens, the home page lists them, each with an Enroll button that presses TSS\'s own Enroll / Save for you.' },
  { key: 'keepAlive', label: 'Keep me signed in', help: 'Stops TSS from signing you out while it is open.' },
  { key: 'bookingReminders', label: 'Enrollment window reminders', help: 'A notification 15 minutes and 1 minute before each window you add below.', needs: 'notifications' }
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
  const sec = el('section', { class: 'group' });
  for (const it of ITEMS) {
    if (it.needs && !chrome[it.needs]) continue; // Firefox for Android has no notifications
    const control = it.options
      ? el('select', { 'aria-label': it.label, onchange: (e) => save({ [it.key]: isNaN(e.target.value) ? e.target.value : Number(e.target.value) }) },
        ...it.options.map(([v, l]) => el('option', { value: String(v), selected: String(settings[it.key]) === String(v) }, l)))
      : el('label', { class: 'switch' },
        el('input', { type: 'checkbox', checked: !!settings[it.key], 'aria-label': it.label, onchange: (e) => save({ [it.key]: e.target.checked }) }),
        el('span'));
    sec.append(el('div', { class: 'opt' }, el('div', { class: 'txt' }, it.label, it.help ? el('small', {}, it.help) : null), control));
  }
  document.getElementById('settings').replaceChildren(sec);
  document.getElementById('reminder-group').hidden = !chrome.notifications || !settings.bookingReminders;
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
    el('div', { class: 'grow' }, r.label || 'Enrollment window', el('small', {}, fmtWhen(r.at), Date.parse(r.at) < Date.now() ? ' (past)' : '')),
    el('button', { 'aria-label': 'Remove', onclick: () => save({ reminders: settings.reminders.filter((x) => x.id !== r.id) }) }, '×'))));

  const next = list.find((r) => Date.parse(r.at) > Date.now());
  const box = document.getElementById('next-window');
  box.hidden = !next;
  if (next) box.replaceChildren(el('div', {}, 'Next: ', el('b', {}, next.label || 'Enrollment window'), ` in ${fmtLeft(Date.parse(next.at) - Date.now())}`), el('small', {}, fmtWhen(next.at)));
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

// Collect mode, for testing (removed before 1.0). TSS pages follow the saved state: a pill
// appears at the top of the page, and tapping it saves, shares or stops.
const collect = document.getElementById('collect');
const showCollect = async () => {
  const { collect: st } = await chrome.storage.local.get('collect');
  const n = ((st && st.entries) || []).length;
  collect.checked = Boolean(st && st.on);
  document.getElementById('collect-help').textContent = collect.checked
    ? `On, ${n} saved. In TSS, tap the "Collecting" pill at the top to share or stop.`
    : `Saves the TSS pages you open, to report a problem.${n ? ` ${n} still saved: turn it on to share them.` : ''}`;
};
collect.addEventListener('change', async () => {
  const { collect: st } = await chrome.storage.local.get('collect');
  await chrome.storage.local.set({ collect: { entries: [], ...st, on: collect.checked, ...(collect.checked ? { startedAt: Date.now(), full: false } : {}) } });
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.collect) showCollect();
});
showCollect();

// RateMyProfessors ratings need access to ratemyprofessors.com (options page, #ratings).
const ratings = document.getElementById('ratings');
if (ratings) {
  const RMP = { origins: ['https://www.ratemyprofessors.com/*'] };
  // Ratings are part of TS+; this only shows when the browser holds back access to the site.
  const showRatings = async () => {
    ratings.hidden = await chrome.permissions.contains(RMP);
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
    if (!ok) document.getElementById('ratings-state').textContent = 'Not allowed. Instructors show no rating until you allow it.';
  });
  showRatings();
}

S.load().then((s) => {
  settings = s;
  renderSettings();
  renderReminders();
});
