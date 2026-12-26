/* The toolbar popup and the full settings page. The settings themselves are in shared/settings-ui.js. */
// Firefox for Android has no notifications.
const showSettings = () => globalThis.TSSPlusSettingsUI.mount(document.getElementById('settings'), { canNotify: Boolean(chrome.notifications) });

// Until you agree to what TS+ does, there is nothing to set: this leads to the page that asks.
const off = document.getElementById('off');
document.getElementById('welcome').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('src/popup/welcome.html') }));
TSSPlusSettings.agreed().then(async (on) => {
  off.hidden = on;
  await TSSPlusSettings.whenAgreed();
  off.hidden = true;
  showSettings();
});

document.getElementById('full').addEventListener('click', (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

if (location.pathname.endsWith('options.html')) document.body.classList.add('full');

// Firefox can install the extension without access to TSS; without it nothing runs.
const ORIGINS = { origins: ['https://tss.ucsd.edu/*', 'https://sis.ucsd.edu/*'] };
async function checkAccess() {
  const ok = await chrome.permissions.contains(ORIGINS);
  document.getElementById('access').hidden = ok;
}
document.getElementById('grant').addEventListener('click', async () => {
  await chrome.permissions.request(ORIGINS);
  checkAccess();
});
checkAccess();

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
