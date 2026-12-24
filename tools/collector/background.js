// Takes the pictures. Browsers only allow captureVisibleTab with access to all sites, so that is asked for
// separately (page.html); only the TSS tab in front is ever captured, when collector.js asks.
const ALL_SITES = { origins: ['<all_urls>'] };

async function status() {
  if (!(await chrome.permissions.contains(ALL_SITES))) return 'needs-permission';
  return chrome.tabs && chrome.tabs.captureVisibleTab ? 'on' : 'unsupported';
}

async function capture(tab) {
  try {
    if (!tab || !tab.active) return { error: 'the tab is not in front' };
    return { data: await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 85 }) };
  } catch (e) {
    return { error: String((e && e.message) || e) };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type === 'open-page') { chrome.tabs.create({ url: chrome.runtime.getURL('page.html') }); return false; }
  (msg.type === 'capture' ? capture(sender.tab) : status().catch(() => 'unsupported')).then(reply);
  return true;
});
