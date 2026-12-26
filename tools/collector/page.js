// The toolbar popup, also opened in a tab to allow pictures.
const S = globalThis.TSSCollected;
const $ = (id) => document.getElementById(id);
const ALL_SITES = { origins: ['<all_urls>'] };

async function draw() {
  const st = await S.state();
  const have = [st.entries.length ? `${st.entries.length} views saved` : '', st.notes ? `a recording with ${st.pics.length} pictures` : ''].filter(Boolean).join(', ');
  $('state').textContent = `${st.on ? (st.mode === 'record' ? 'Recording. Use TSS normally.' : 'Saving real pages. Open each TSS page once.') : 'Not collecting.'} ${have ? `So far: ${have}.` : ''}${st.full ? ' It is full: get the file, then delete what is saved.' : ''}`;
  $('start').hidden = st.on;
  $('stop').hidden = !st.on;
  $('share').hidden = !have;
  const shots = await chrome.permissions.contains(ALL_SITES);
  $('shots').hidden = shots;
  $('shots-on').hidden = !shots;
}
for (const mode of ['pages', 'record']) $(mode).addEventListener('click', () => S.change({ on: true, mode, startedAt: Date.now(), full: false }));
$('stop').addEventListener('click', () => S.change({ on: false }));
$('share').addEventListener('click', async () => {
  await S.change({ on: false });
  setTimeout(() => S.offer($('offer')), 400); // the TSS tab writes down its last moments
});
$('allow').addEventListener('click', () => chrome.permissions.request(ALL_SITES).then(draw, draw)); // first in the click, or it is refused
chrome.storage.onChanged.addListener(draw);
draw();
