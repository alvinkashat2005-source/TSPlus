// The toolbar popup, also opened in a tab to allow pictures.
const S = globalThis.TSSCollected;
const $ = (id) => document.getElementById(id);
const ALL_SITES = { origins: ['<all_urls>'] };

async function draw() {
  const st = await S.state();
  const n = st.entries.length;
  $('state').textContent = `${st.on ? 'Collecting. Open TSS pages; each is saved once it has loaded.' : 'Not collecting.'} ${n} saved.${st.full ? ' It is full: get the file, then delete the saved pages.' : ''}`;
  $('toggle').textContent = st.on ? 'Stop' : n ? 'Keep collecting' : 'Start collecting';
  $('share').hidden = !n;
  const shots = await chrome.permissions.contains(ALL_SITES);
  $('shots').hidden = shots;
  $('shots-on').hidden = !shots;
}
$('toggle').addEventListener('click', async () => {
  const { on } = await S.state();
  await S.change(on ? { on: false } : { on: true, startedAt: Date.now(), full: false });
});
$('share').addEventListener('click', async () => {
  await S.change({ on: false });
  S.offer($('offer'));
});
$('allow').addEventListener('click', () => chrome.permissions.request(ALL_SITES).then(draw, draw)); // first in the click, or it is refused
chrome.storage.onChanged.addListener(draw);
draw();
