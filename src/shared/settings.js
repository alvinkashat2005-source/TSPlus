/*
 * Settings shared by the content scripts, popup and background worker.
 * Loaded as a classic script everywhere, so it attaches to globalThis.
 */
(function (root) {
  const DEFAULTS = {
    // Look and feel
    theme: 'default', // default | auto | sap_horizon | sap_horizon_dark | sap_horizon_hcb | sap_horizon_hcw
    tritonColors: true, // UCSD navy and gold shell
    compact: false, // denser tables and lists
    declutter: true, // "Hide things on this page"
    mainCampusMode: true, // hide the Extended Studies (DES) and UCSD Alumni sections
    appGrid: true, // phones: link lists become a grid of icons
    compactTables: true, // phones: the stacked extra columns under table rows become a tight grid
    compactFilters: true, // phones: unused filter fields fold away behind "More filters"
    phoneFit: true, // phones: smaller header photos, full-width timetable and form fields
    clock12: true, // 12-hour times instead of TSS's 24-hour class times
    cleanCalendar: true, // home page calendar: fills the card, dots for class days
    autoHideHeader: true, // phones: the top bar slides away while scrolling down
    tidyEmpty: true, // drop big illustrations from empty widgets
    compactProfile: true, // phones: the home page's profile card becomes a name + TSN bar
    tidyEnroll: true, // phones: enrollment page tidied, Enroll / Save a big full-width button
    readableTimetable: true, // phones: My Timetable as a list of days in place of TSS's 7-column grid
    mergeLinks: true, // phones: More Links joins TSS Apps (without Canvas, Class Planner, voter registration)
    textScale: 100, // percent
    focusRings: true, // clearer keyboard focus outlines

    // Navigation
    palette: true, // Ctrl/Cmd+K command palette
    launcher: true, // floating TS+ button
    courseCodeFix: true, // "cse 12" -> "CSE-012" in search boxes
    enrollTerms: false, // show "Enroll" instead of "Book"
    backClosesTab: true, // TSS's back button in a tab TSS opened (Go To Enrollment) closes it
    passEnroll: true, // star (wishlist) classes on their enrollment page, enroll with one tap on the home page when the pass opens

    // Tools
    planner: true, // weekly calendar, conflicts, .ics export
    plannerSync: true, // fill the planner from My Timetable and My Courses
    gpa: true, // GPA, term summaries and transcript PDF on Academic History
    tidyClasses: true, // Schedule of Classes: simpler course list and course pages
    rmpRatings: true, // RateMyProfessors chips next to instructors (after allowing the site)

    // Reliability
    keepAlive: true, // keep the session from timing out
    keepAliveMinutes: 8,
    sessionRecovery: true, // offer to return to the last page after a timeout
    loadingWatchdog: true, // offer a reload when TSS hangs on a spinner
    fixStuckPages: true, // reload by itself when TSS opens My Home in place of the page in the address
    watchdogSeconds: 25,
    maintenanceBanner: true, // nightly 11pm to 7am PT downtime notice

    // Extras
    rmpContextMenu: true, // right click a name to look it up on RateMyProfessors
    bookingReminders: true,
    reminders: [], // [{ id, label, at (ISO string) }]
    reminderLeadMinutes: [15, 1],

    // Planner data
    quarterStart: '', // YYYY-MM-DD, first day of instruction (for .ics export)
    quarterEnd: '' // YYYY-MM-DD, last day of instruction
  };

  const STORAGE_KEY = 'settings';

  function merge(stored) {
    return Object.assign({}, DEFAULTS, stored || {});
  }

  async function load() {
    const data = await chrome.storage.sync.get(STORAGE_KEY);
    return merge(data[STORAGE_KEY]);
  }

  async function save(patch) {
    const current = await load();
    const next = Object.assign(current, patch);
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
