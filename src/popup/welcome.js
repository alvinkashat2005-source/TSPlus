/* Opens once after TS+ is installed in Chrome: what it does with your information, and the button that turns it on. */
const ask = document.getElementById('ask');
const on = document.getElementById('on');

TSSPlusSettings.agreed().then(async (already) => {
  ask.hidden = already;
  await TSSPlusSettings.whenAgreed();
  ask.hidden = true;
  on.hidden = false;
  on.focus();
});

document.getElementById('yes').addEventListener('click', () => {
  TSSPlusSettings.agree().catch(() => {
    document.getElementById('problem').textContent = 'Your browser could not save that. Please try again.';
  });
});

document.getElementById('no').addEventListener('click', async () => {
  const tab = await chrome.tabs.getCurrent();
  if (tab) chrome.tabs.remove(tab.id);
});
