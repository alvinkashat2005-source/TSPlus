// TS+ when things go wrong around it: no Wi-Fi, a connection cut in the middle of enrolling, a slow page, a session that
// ended, TS+ updated under an open tab. Made-up pages (mock-pass.html). Usage: node tests/e2e/trouble.mjs
import fs from 'node:fs';
import path from 'node:path';
import { launch, check, done, here } from './common.mjs';

const mock = fs.readFileSync(path.join(here, 'mock-pass.html'), 'utf8');
const key = (n) => `/Detail/EventPackage/SM/${n}/00000000/0/0/2026/3`;
const GOOD = { loadMs: 100, answerMs: 300, toast: 'Your booking was successful.', status: 'Enrolled' };

/** The home page with one class saved and its pass open. `net.frame` answers what the hidden page asks for. */
async function world(say = {}) {
  const { ctx, sw } = await launch({});
  const net = { frame: null, down: false };
  await ctx.route('https://tss.ucsd.edu/**', (r) => {
    if (net.down) return r.abort('internetdisconnected');
    if (net.frame && r.request().frame().parentFrame()) return net.frame(r);
    return r.fulfill({ contentType: 'text/html', body: mock });
  });
  await sw.evaluate((k) => chrome.storage.local.set({ passTimesAt: { at: Date.now(), ok: true }, passTimes: [{ term: '2026/2027 winter', name: 'Second Pass', opens: 1, closes: 4070908799000 }],
    passClasses: [{ key: k, hash: `ZUSModule-display?TileType=MYMOD&${k}/?`, code: 'ABC-225', title: 'Example', grading: 'Letter Grade', term: '2026/2027 winter' }] }), key(225));
  const p = await ctx.newPage();
  await p.goto('https://tss.ucsd.edu/fiori#Shell-home');
  await p.waitForSelector('.tssp-pass-go');
  await p.evaluate((s) => localStorage.setItem('mockSay', JSON.stringify({ 225: s })), { ...GOOD, ...say });
  /** Presses Enroll and gives { state, text, button, pressed, tried } once the row says how it went. `tried`: a hidden page was opened. */
  const enroll = async () => {
    await p.evaluate(() => {
      window.tried = false;
      new MutationObserver((l) => l.some((m) => [...m.addedNodes].some((n) => n.className === 'tssp-pass-frame')) && (window.tried = true)).observe(document.body, { childList: true });
    });
    await p.locator('.tssp-pass-go').click();
    await p.waitForFunction(() => !/^(ready|queued|loading|grading|pressed)$/.test(document.querySelector('.tssp-pass-row').dataset.state), null, { timeout: 40000 }).catch(() => {});
    return p.evaluate(() => {
      const row = document.querySelector('.tssp-pass-row');
      return { state: row.dataset.state, text: row.querySelector('.tssp-pass-said')?.textContent || '', button: row.querySelector('.tssp-pass-go').textContent, pressed: JSON.parse(localStorage.getItem('mockPressed') || '[]').length, tried: window.tried };
    });
  };
  return { ctx, sw, p, net, enroll };
}

const cases = {
  async offline() {
    const w = await world();
    await w.ctx.setOffline(true);
    const r = await w.enroll();
    check('Enroll without Wi-Fi says so at once, and presses nothing', r.state === 'noload' && /offline/.test(r.text) && !r.tried && r.pressed === 0, JSON.stringify(r));
    await w.ctx.setOffline(false);
    const again = await w.enroll();
    check('...and "Try again" works once it is back', again.state === 'enrolled' && again.pressed === 1, JSON.stringify(again));
    await w.ctx.close();
  },
  async cutInTheMiddle() {
    await Promise.all([{ box: 'Communication error', toast: '' }, { toast: 'Connection error. Try again later.' }].map(async (say) => {
      const w = await world({ status: '', ...say });
      const r = await w.enroll();
      check(`"${say.box || say.toast}" after the press is not called a failure: you may be enrolled`, r.state === 'unknown' && /\. Check My Courses/.test(r.text) && r.button === 'Open' && r.pressed === 1, JSON.stringify(r));
      await w.ctx.close();
    }));
    const w = await world({ box: 'HTTP request failed', toast: '' }); // ...but the page then shows you are in
    const r = await w.enroll();
    check('...and when the page then says Enrolled, that counts', r.state === 'enrolled' && r.pressed === 1, JSON.stringify(r));
    await w.ctx.close();
  },
  async slowPage() {
    const w = await world();
    w.net.frame = async (r) => { await new Promise((z) => { setTimeout(z, 15000); }); await r.fulfill({ contentType: 'text/html', body: mock }); };
    const r = await w.enroll();
    check('a page that takes 15 seconds still enrolls, once', r.state === 'enrolled' && r.pressed === 1, JSON.stringify(r));
    await w.ctx.close();
  },
  async signedOut() {
    const w = await world();
    await w.ctx.route('https://signin.example.edu/**', (r) => r.fulfill({ contentType: 'text/html', body: 'Sign in' }));
    w.net.frame = (r) => r.fulfill({ status: 302, headers: { location: 'https://signin.example.edu/' } });
    const r = await w.enroll();
    check('sent to the sign-in site: nothing pressed, and TS+ says you may have to sign in', r.state === 'noframe' && /sign in again/.test(r.text) && r.pressed === 0, JSON.stringify(r));
    await w.ctx.close();
  },
  async wifiDrops() {
    const w = await world();
    await w.ctx.setOffline(true);
    w.net.down = true;
    await w.p.evaluate(() => {
      window.sameLoad = true;
      const d = document.createElement('div');
      d.className = 'sapMDialogError';
      d.style.cssText = 'position:fixed;top:0;width:200px;height:60px';
      d.textContent = 'Failed to load UI5 component for navigation intent';
      document.body.append(d);
    });
    await w.p.waitForTimeout(2000);
    const kept = await w.p.evaluate(() => window.sameLoad === true).catch(() => false);
    w.net.down = false;
    await w.ctx.setOffline(false);
    await w.p.waitForFunction(() => !window.sameLoad && document.getElementById('app'), null, { timeout: 8000 }).catch(() => {});
    const fresh = await w.p.evaluate(() => !window.sameLoad && Boolean(document.getElementById('app'))).catch(() => false);
    check('TSS breaks because the Wi-Fi dropped: TS+ reloads when it is back, not into a "no internet" page', kept && fresh, `${kept} ${fresh}`);
    await w.ctx.close();
  },
  async updated() {
    const w = await world();
    await w.sw.evaluate(() => chrome.runtime.reload()).catch(() => {});
    const toast = () => w.p.evaluate(() => document.getElementById('tssplus-root').shadowRoot.querySelector('.toast[data-id="updated"]')?.textContent || '');
    await w.p.waitForFunction(() => document.getElementById('tssplus-root').shadowRoot.querySelector('.toast[data-id="updated"]'), null, { timeout: 9000 }).catch(() => {});
    check('TS+ updated under an open tab: it asks you to reload', /TS\+ was updated/.test(await toast()), await toast());
    const r = await w.enroll();
    check('...and Enroll says the same instead of hanging', r.state === 'stopped' && /Reload/.test(r.text) && r.pressed === 0 && !r.tried, JSON.stringify(r));
    await w.ctx.close();
  }
};
await Promise.all(Object.entries(cases).map(([name, run]) => run().catch((e) => check(`${name} ran`, false, e.message.slice(0, 300)))));

// The notice about the nightly downtime, at a made-up hour: under the top bar, and taps go through it.
{
  const { ctx } = await launch({ viewport: { width: 384, height: 719 }, hasTouch: true });
  const p = await ctx.newPage();
  await p.goto('https://tss.ucsd.edu/shell#YStudent-Overview');
  await p.waitForFunction(() => document.getElementById('tssplus-root') && document.getElementById('tssp-search'));
  const r = await p.evaluate(() => {
    const b = document.createElement('div');
    b.className = 'banner soon';
    b.innerHTML = '<span>x</span><span>Heads up: TSS goes down for nightly maintenance in 14 min. Save your work.</span><button>x</button>';
    document.getElementById('tssplus-root').shadowRoot.append(b);
    const covered = [...document.querySelectorAll('#shell-header a, #shell-header [role=button], #shell-header button')].filter((e) => { const x = e.getBoundingClientRect(); return x.width && document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2)?.id === 'tssplus-root'; }).map((e) => e.id);
    const at = b.getBoundingClientRect();
    const x = b.querySelector('button').getBoundingClientRect();
    return { covered, through: document.elementFromPoint(at.left + 60, at.top + at.height / 2)?.id !== 'tssplus-root', x: document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2)?.id === 'tssplus-root' };
  });
  check('phone: the downtime notice covers none of the top bar\'s buttons, and only its x takes taps', !r.covered.length && r.through && r.x, JSON.stringify(r));
  await ctx.close();
}
done();
