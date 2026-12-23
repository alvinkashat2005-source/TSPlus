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
    passEnroll: true, // star (wishlist) classes on their enrollment page, enroll with one tap on the home page when the pass opens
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

  async function save(patch) {
    const next = merge(Object.assign(await load(), patch));
    await chrome.storage.sync.set({ [STORAGE_KEY]: next });
    return next;
  }

  function onChange(callback) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'sync' && changes[STORAGE_KEY]) {
        callback(merge(changes[STORAGE_KEY].newValue), merge(changes[STORAGE_KEY].oldValue));
      }
    });
  }

  root.TSSPlusSettings = { DEFAULTS, STORAGE_KEY, load, save, onChange, merge };
})(typeof globalThis !== 'undefined' ? globalThis : self);
