// Takes the pictures and packs what is saved.
// Pictures: Browsers only allow captureVisibleTab with access to all sites, so that is asked for
// separately (page.html); only the TSS tab in front is ever captured, when collector.js asks.
const ALL_SITES = { origins: ['<all_urls>'] };

async function status() {
  if (!(await chrome.permissions.contains(ALL_SITES))) return 'needs-permission';
  return chrome.tabs && chrome.tabs.captureVisibleTab ? 'on' : 'unsupported';
}

/** Text, squeezed (gzip) and written as letters (base64): a page is about a tenth of its size. */
async function pack(text) {
  const bytes = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  let out = '';
  for (let i = 0; i < bytes.length; i += 32768) out += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(out);
}

async function capture(tab, quality = 85) {
  try {
    if (!tab || !tab.active) return { error: 'the tab is not in front' };
    return { data: await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality }) };
  } catch (e) {
    return { error: String((e && e.message) || e) };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type === 'open-page') { chrome.tabs.create({ url: chrome.runtime.getURL('page.html') }); return false; }
  if (msg.type === 'pack') { pack(msg.text).then(reply, () => reply(null)); return true; }
  (msg.type === 'capture' ? capture(sender.tab, msg.quality) : status().catch(() => 'unsupported')).then(reply);
  return true;
});
