/*
 * Settings shared by the content scripts, popup and background worker.
 * Loaded as a classic script everywhere, so it attaches to globalThis.
 */
(function (root) {
  // What you can choose. Everything else in TS+ is always on.
  const DEFAULTS = {
    theme: 'default', // default | auto | sap_horizon | sap_horizon_dark | sap_horizon_hcb | sap_horizon_hcw
    textScale: 100, // percent
    mainCampusMode: true, // hide the Extended Studies (DES) and UCSD Alumni sections
    passEnroll: true, // add classes to your pass on their enrollment page, enroll with one tap on the home page when the pass opens
    keepAlive: true, // keep the session from timing out
    bookingReminders: true, // notifications before each enrollment window

    // Your data, not choices
    reminders: [], // enrollment windows: [{ id, label, at (ISO string) }]
    quarterStart: '', // YYYY-MM-DD, instruction dates typed in before the planner kept them per quarter
    quarterEnd: ''
  };

  const STORAGE_KEY = 'settings';

  /** Saved settings over the defaults. Switches older versions had are ignored, so what they turned off is on again. */
  function merge(stored) {
    const s = { ...DEFAULTS };
    for (const k of Object.keys(DEFAULTS)) if (stored && stored[k] !== undefined) s[k] = stored[k];
    if (s.theme === 'invert') s.theme = 'sap_horizon_dark'; // the filter-based dark mode is gone
    return s;
  }

  async function load() {
    const data = await chrome.storage.sync.get(STORAGE_KEY);
    return merge(data[STORAGE_KEY]);
  }

  /*
   * Saves changes, one write at a time, each from what is stored by then. Changes made
   * while a write is under way go out together in the next one, so none undoes another.
   * Rejects when the browser will not keep them: sync storage takes 8 KB for this item
   * and 120 writes a minute.
   */
  let last = Promise.resolve();
  let waiting = null; // the write that has not begun: { patch, done }
  function save(patch) {
    if (waiting) {
      Object.assign(waiting.patch, patch);
      return waiting.done;
    }
    const mine = { patch: { ...patch } };
    waiting = mine;
    mine.done = last.then(async () => {
      waiting = null;
      const next = merge(Object.assign(await load(), mine.patch));
      await chrome.storage.sync.set({ [STORAGE_KEY]: next });
      return next;
    });
    last = mine.done.catch(() => {});
    return mine.done;
  }

  function onChange(callback) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'sync' && changes[STORAGE_KEY]) {
        callback(merge(changes[STORAGE_KEY].newValue), merge(changes[STORAGE_KEY].oldValue));
      }
    });
  }

  /*
   * Chrome's store wants you to be told, inside the extension, what it does with your information, and to
   * agree before it starts: src/popup/welcome.html. Until then TS+ is off. Firefox asks by itself when you
   * install an add-on, so only the Chrome package (the one with a service worker) has this step.
   */
  const AGREED_KEY = 'agreed';
  const mustAsk = () => Boolean((chrome.runtime.getManifest().background || {}).service_worker);

  async function agreed() {
    return !mustAsk() || Boolean((await chrome.storage.local.get(AGREED_KEY))[AGREED_KEY]);
  }
  const agree = () => chrome.storage.local.set({ [AGREED_KEY]: { at: Date.now() } });

  /** Settles once you have agreed, here or in another tab. */
  function whenAgreed() {
    return new Promise((resolve) => {
      const on = (changes, area) => area === 'local' && changes[AGREED_KEY] && changes[AGREED_KEY].newValue && yes();
      const yes = () => {
        chrome.storage.onChanged.removeListener(on);
        resolve();
      };
      chrome.storage.onChanged.addListener(on);
      agreed().then((is) => is && yes());
    });
  }

  root.TSSPlusSettings = { DEFAULTS, STORAGE_KEY, load, save, onChange, merge, agreed, agree, whenAgreed };
})(typeof globalThis !== 'undefined' ? globalThis : self);
