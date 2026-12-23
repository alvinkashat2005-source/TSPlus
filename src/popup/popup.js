/* The toolbar popup and the full settings page. The settings themselves are in shared/settings-ui.js. */
// Firefox for Android has no notifications.
globalThis.TSSPlusSettingsUI.mount(document.getElementById('settings'), { canNotify: Boolean(chrome.notifications) });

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
