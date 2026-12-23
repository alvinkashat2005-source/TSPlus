/*
 * Background worker:
 *  - booking window reminders (alarms + notifications)
 *  - right-click "Look up on RateMyProfessors"
 *  - opening the settings page for content scripts
 *  - RateMyProfessors ratings next to instructors (only after you allow
 *    ratemyprofessors.com in the settings; only instructor names are sent)
 */
// Chrome runs this as a service worker; Firefox loads it as an event page with
// settings.js listed before it in the manifest.
if (typeof TSSPlusSettings === 'undefined' && typeof importScripts === 'function') importScripts('shared/settings.js');

// Firefox for Android has no context menus or notifications.
const HAS_MENUS = Boolean(chrome.contextMenus);
const HAS_NOTIFICATIONS = Boolean(chrome.notifications);

const TSS_URL = 'https://sis.ucsd.edu/';
const RMP_MENU = 'tssplus-rmp';
const RMP_SCHOOL_ID = 1079; // UC San Diego on ratemyprofessors.com

async function syncContextMenu(settings) {
  if (!HAS_MENUS) return;
  await chrome.contextMenus.removeAll();
  if (!settings.rmpContextMenu) return;
  chrome.contextMenus.create({
    id: RMP_MENU,
    title: 'Look up "%s" on RateMyProfessors',
    contexts: ['selection'],
    documentUrlPatterns: ['https://tss.ucsd.edu/*', 'https://sis.ucsd.edu/*']
  });
}

async function syncAlarms(settings) {
  const alarms = await chrome.alarms.getAll();
  await Promise.all(alarms.filter((a) => a.name.startsWith('rem|')).map((a) => chrome.alarms.clear(a.name)));
  if (!settings.bookingReminders || !HAS_NOTIFICATIONS) return;
  const now = Date.now();
  for (const r of settings.reminders || []) {
    const at = Date.parse(r.at);
    if (Number.isNaN(at)) continue;
    for (const lead of settings.reminderLeadMinutes || [15, 1]) {
      const when = at - lead * 60 * 1000;
      if (when > now) chrome.alarms.create(`rem|${r.id}|${lead}`, { when });
    }
  }
}

async function syncAll() {
  const settings = await TSSPlusSettings.load();
  await Promise.all([syncContextMenu(settings), syncAlarms(settings)]);
}

chrome.runtime.onInstalled.addListener(syncAll);
chrome.runtime.onStartup.addListener(syncAll);
TSSPlusSettings.onChange(async (next, prev) => {
  if (next.rmpContextMenu !== prev.rmpContextMenu) await syncContextMenu(next);
  if (JSON.stringify([next.reminders, next.bookingReminders, next.reminderLeadMinutes]) !==
      JSON.stringify([prev.reminders, prev.bookingReminders, prev.reminderLeadMinutes])) await syncAlarms(next);
});

chrome.contextMenus?.onClicked.addListener((info) => {
  if (info.menuItemId !== RMP_MENU || !info.selectionText) return;
  const q = encodeURIComponent(info.selectionText.trim().replace(/\s+/g, ' ').slice(0, 80));
  chrome.tabs.create({ url: `https://www.ratemyprofessors.com/search/professors/${RMP_SCHOOL_ID}?q=${q}` });
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (!alarm.name.startsWith('rem|')) return;
  const [, id, lead] = alarm.name.split('|');
  const settings = await TSSPlusSettings.load();
  const r = (settings.reminders || []).find((x) => x.id === id);
  if (!r) return;
  const mins = Number(lead);
  chrome.notifications.create(`open|${id}|${Date.now()}`, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon128.png'),
    title: mins <= 1 ? `${r.label || 'Enrollment window'} opens in 1 minute` : `${r.label || 'Enrollment window'} opens in ${mins} minutes`,
    message: 'Click to open TSS and sign in now so you are ready.',
    priority: 2,
    requireInteraction: mins <= 1
  });
});

chrome.notifications?.onClicked.addListener((nid) => {
  if (nid.startsWith('open|')) {
    chrome.tabs.create({ url: TSS_URL });
    chrome.notifications.clear(nid);
  }
});

// Screenshots for collect mode. Browsers only allow tabs.captureVisibleTab with
// access to all sites, so TS+ asks for that separately (options page, #screenshots)
// and only captures TSS tabs, only when collect mode asks.
const ALL_SITES = { origins: ['<all_urls>'] };

async function shotStatus() {
  // Firefox only adds captureVisibleTab once the permission is granted.
  if (!(await chrome.permissions.contains(ALL_SITES))) return 'needs-permission';
  return chrome.tabs && chrome.tabs.captureVisibleTab ? 'on' : 'unsupported';
}

async function captureTab(tab) {
  try {
    if (!tab || !/^https:\/\/tss\.ucsd\.edu\//.test(tab.url || '')) return { error: 'not a TSS tab' };
    if (!tab.active) return { error: 'tab not in front' }; // the picture is of the front tab
    const data = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 85 });
    return { data };
  } catch (e) {
    return { error: String((e && e.message) || e) };
  }
}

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
      credentials: 'omit'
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
  if (msg.type === 'openOptions') chrome.runtime.openOptionsPage();
  if (msg.type === 'openScreenshots') chrome.tabs.create({ url: chrome.runtime.getURL('src/popup/options.html#screenshots') });
  if (msg.type === 'shotStatus') return answer(shotStatus().catch(() => 'unsupported'), sendResponse);
  if (msg.type === 'capture') return answer(captureTab(sender.tab), sendResponse);
  if (msg.type === 'rmpSearch' || msg.type === 'rmpDetails') return answer(rmpLookup(msg), sendResponse);
  if (msg.type === 'rmpStatus') return answer(chrome.permissions.contains(RMP).catch(() => false), sendResponse);
  if (msg.type === 'openRatings') chrome.tabs.create({ url: chrome.runtime.getURL('src/popup/options.html#ratings') });
});
