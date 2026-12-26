/*
 * Background worker:
 *  - booking window reminders (alarms + notifications)
 *  - RateMyProfessors ratings next to instructors (only
 *    instructor names are sent to ratemyprofessors.com)
 */
// Chrome runs this as a service worker; Firefox loads it as an event page with
// settings.js listed before it in the manifest.
if (typeof TSSPlusSettings === 'undefined' && typeof importScripts === 'function') importScripts('shared/settings.js');

// Firefox for Android has no notifications.
const HAS_NOTIFICATIONS = Boolean(chrome.notifications);

const TSS_URL = 'https://sis.ucsd.edu/';
const REMINDER_MINUTES = [15, 1]; // before each enrollment window

async function syncAlarms(settings) {
  const alarms = await chrome.alarms.getAll();
  await Promise.all(alarms.filter((a) => a.name.startsWith('rem|')).map((a) => chrome.alarms.clear(a.name)));
  if (!settings.bookingReminders || !HAS_NOTIFICATIONS) return;
  const now = Date.now();
  for (const r of settings.reminders || []) {
    const at = Date.parse(r.at);
    if (Number.isNaN(at)) continue;
    for (const lead of REMINDER_MINUTES) {
      const when = at - lead * 60 * 1000;
      if (when > now) chrome.alarms.create(`rem|${r.id}|${lead}`, { when });
    }
  }
}

// One at a time, each from the settings as they are by then: an older reading that came in late took a new window's alarms away.
let syncing = Promise.resolve();
function syncAll() {
  syncing = syncing.catch(() => {}).then(async () => (await TSSPlusSettings.agreed()) && syncAlarms(await TSSPlusSettings.load()));
  return syncing;
}

// TS+ is off until you agree to what it does (shared/settings.js): the page that asks opens by itself once, and the button says so.
async function showWhetherOn() {
  const on = await TSSPlusSettings.agreed();
  await chrome.action.setBadgeText({ text: on ? '' : 'OFF' });
  return on;
}
showWhetherOn();
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.agreed) return;
  showWhetherOn();
  syncAll();
});

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (/^(install|update)$/.test(reason) && !(await TSSPlusSettings.agreed())) chrome.tabs.create({ url: chrome.runtime.getURL('src/popup/welcome.html') });
});
chrome.runtime.onInstalled.addListener(() => {
  syncAll();
  chrome.storage.local.remove(['hiddenItems', 'launcherPos']); // "Hide things" and the floating button, both gone since 0.20.0
  clearCollected();
});

/** Test versions could save TSS pages, with their text and pictures ("Collect pages"). What is left of them goes. */
async function clearCollected() {
  const old = Object.keys(await chrome.storage.local.get(null)).filter((k) => k === 'collect' || k.startsWith('collect:') || k.startsWith('collect-shot:'));
  if (old.length) await chrome.storage.local.remove(old);
}
chrome.runtime.onStartup.addListener(syncAll);
TSSPlusSettings.onChange(async (next, prev) => {
  if (JSON.stringify([next.reminders, next.bookingReminders]) !==
      JSON.stringify([prev.reminders, prev.bookingReminders])) await syncAll();
});

/** `stay`: on screen until you click it, in browsers that can. Firefox refuses a notification that asks for it. */
async function notify(id, options, stay) {
  try {
    await chrome.notifications.create(id, { ...options, requireInteraction: stay });
  } catch (_) {
    await chrome.notifications.create(id, options);
  }
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (!alarm.name.startsWith('rem|')) return;
  const id = alarm.name.split('|')[1];
  const settings = await TSSPlusSettings.load();
  const r = (settings.reminders || []).find((x) => x.id === id);
  if (!r) return;
  // Counted from the window itself: alarms missed while the computer slept go off when it wakes, all at once.
  const left = Date.parse(r.at) - Date.now();
  const mins = Math.max(1, Math.round(left / 60000));
  const name = r.label || 'Enrollment window';
  await notify(`open|${id}`, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon128.png'),
    title: left > 0 ? `${name} opens in ${mins} minute${mins === 1 ? '' : 's'}` : `${name} is open`,
    message: left > 0 ? 'Click to open TSS and sign in now so you are ready.'
      : `It opened ${new Date(r.at).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. Click to open TSS and sign in.`,
    priority: 2
  }, left < 90 * 1000);
});

chrome.notifications?.onClicked.addListener((nid) => {
  if (nid.startsWith('open|')) {
    chrome.tabs.create({ url: TSS_URL });
    chrome.notifications.clear(nid);
  }
});

// Firefox answers a message with the listener's promise; Chrome with sendResponse.
const ANSWERS_WITH_PROMISE = typeof browser !== 'undefined';
function answer(promise, sendResponse) {
  if (ANSWERS_WITH_PROMISE) return promise;
  promise.then(sendResponse);
  return true;
}

// RateMyProfessors ratings. The site's public GraphQL endpoint (the one its own
// pages use) is asked for UC San Diego teachers by name. Results are kept for a
// few days so each name is looked up once.
const RMP = { origins: ['https://www.ratemyprofessors.com/*'] };
const RMP_URL = 'https://www.ratemyprofessors.com/graphql';
const RMP_SCHOOL = 'U2Nob29sLTEwNzk='; // School-1079, UC San Diego
const RMP_TTL = 3 * 864e5;
const RMP_WAIT_MS = 10000; // the site has this long to answer; the next names wait meanwhile
const RMP_FIELDS = 'id legacyId firstName lastName department avgRating avgDifficulty numRatings wouldTakeAgainPercent';
const RMP_SEARCH = `query($q: TeacherSearchQuery!){ newSearch { teachers(query: $q, first: 8){ edges { node { ${RMP_FIELDS} } } } } }`;
const RMP_DETAILS = `query($id: ID!){ node(id: $id){ ... on Teacher { ${RMP_FIELDS} teacherRatingTags { tagName tagCount }
  ratings(first: 5){ edges { node { comment class date helpfulRating difficultyRating grade wouldTakeAgain } } } } } }`;
let rmpQueue = Promise.resolve();

async function rmpCached(key, load) {
  const { rmpCache = {} } = await chrome.storage.local.get('rmpCache');
  const hit = rmpCache[key];
  if (hit && Date.now() - hit.at < RMP_TTL) return hit.v;
  const v = await load();
  const fresh = (await chrome.storage.local.get('rmpCache')).rmpCache || {};
  fresh[key] = { at: Date.now(), v };
  const keys = Object.keys(fresh);
  if (keys.length > 400) keys.sort((a, b) => fresh[a].at - fresh[b].at).slice(0, keys.length - 400).forEach((k) => delete fresh[k]);
  await chrome.storage.local.set({ rmpCache: fresh });
  return v;
}

function rmpPost(query, variables) {
  // One request at a time: a page can list many instructors.
  const run = rmpQueue.then(async () => {
    const res = await fetch(RMP_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Basic dGVzdDp0ZXN0' },
      body: JSON.stringify({ query, variables }),
      credentials: 'omit',
      signal: AbortSignal.timeout(RMP_WAIT_MS)
    });
    if (!res.ok) throw new Error(`RateMyProfessors answered ${res.status}`);
    const json = await res.json();
    if (json.errors && !json.data) throw new Error('RateMyProfessors could not answer');
    return json.data;
  });
  rmpQueue = run.catch(() => {});
  return run;
}

async function rmpLookup(msg) {
  if (!(await chrome.permissions.contains(RMP))) return { status: 'noperm' };
  try {
    if (msg.type === 'rmpSearch') {
      const q = String(msg.query || '').slice(0, 80);
      if (!q) return { status: 'ok', teachers: [] };
      const teachers = await rmpCached(`s:${q}`, async () => {
        const data = await rmpPost(RMP_SEARCH, { q: { text: q, schoolID: RMP_SCHOOL } });
        return ((data && data.newSearch && data.newSearch.teachers && data.newSearch.teachers.edges) || []).map((e) => e.node);
      });
      return { status: 'ok', teachers };
    }
    const id = String(msg.id || '');
    const teacher = await rmpCached(`d:${id}`, async () => {
      const data = await rmpPost(RMP_DETAILS, { id });
      const t = data && data.node;
      return t ? { ...t, ratings: ((t.ratings && t.ratings.edges) || []).map((e) => e.node) } : null;
    });
    return { status: 'ok', teacher };
  } catch (e) {
    return { status: 'error', error: String((e && e.message) || e) };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return;
  if (msg.type === 'canNotify') return answer(Promise.resolve(HAS_NOTIFICATIONS), sendResponse);
  if (msg.type === 'rmpSearch' || msg.type === 'rmpDetails') return answer(rmpLookup(msg), sendResponse);
  if (msg.type === 'rmpStatus') return answer(chrome.permissions.contains(RMP).catch(() => false), sendResponse);
  if (msg.type === 'openRatings') chrome.tabs.create({ url: chrome.runtime.getURL('src/popup/options.html#ratings') });
});
