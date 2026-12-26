// Builds browser-specific packages from the shared source.
//   node scripts/build.mjs          -> dist/chrome, dist/firefox and a .zip of each
// The manifest.json at the repo root is the Chrome one, so "Load unpacked" on the
// repo folder keeps working in Chrome without a build.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const FILES = ['icons', 'src'];

// Firefox needs a stable add-on id. Do not change it after publishing: it is how
// Firefox ties updates and stored settings to the add-on.
const GECKO_ID = '{acf9ef33-2714-4e74-a809-4d4f90c8241a}';
// Firefox 140 (an ESR release) is the first to read data_collection_permissions,
// which addons.mozilla.org requires; Firefox for Android added it in 142.
const MIN_FIREFOX = '140.0';
const MIN_FIREFOX_ANDROID = '142.0';

function firefoxManifest(m) {
  const out = structuredClone(m);
  delete out.minimum_chrome_version;
  // Firefox runs MV3 backgrounds as event pages, not service workers.
  out.background = { scripts: ['src/shared/settings.js', 'src/background.js'] };
  out.browser_specific_settings = {
    gecko: {
      id: GECKO_ID,
      strict_min_version: MIN_FIREFOX,
      // Required by addons.mozilla.org. TS+ itself collects nothing, but the instructor
      // names shown on TSS go to ratemyprofessors.com to look up their ratings.
      data_collection_permissions: { required: ['websiteContent'] }
    },
    gecko_android: { strict_min_version: MIN_FIREFOX_ANDROID }
  };
  return out;
}

function build(name, manifest, from = root, files = FILES) {
  const dir = path.join(dist, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  for (const f of files) fs.cpSync(path.join(from, f), path.join(dir, f), { recursive: true });
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  const zip = path.join(dist, `${from === root ? 'tss-plus' : 'tss'}-${name}-${manifest.version}.zip`);
  fs.rmSync(zip, { force: true });
  execFileSync('zip', ['-qr', '-X', zip, '.', '-x', '*.DS_Store'], { cwd: dir });
  console.log(`built ${path.relative(root, dir)} and ${path.relative(root, zip)}`);
}

const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
build('chrome', manifest);
build('firefox', firefoxManifest(manifest));

// The collector (tools/collector, for debugging). Its folder is the Chrome one, to load unpacked; this is the Firefox one.
const tool = path.join(root, 'tools/collector');
if (!fs.existsSync(tool)) process.exit(0); // the public copy goes without it
const collector = JSON.parse(fs.readFileSync(path.join(tool, 'manifest.json'), 'utf8'));
delete collector.minimum_chrome_version;
collector.background = { scripts: ['background.js'] };
collector.browser_specific_settings = {
  gecko: { id: 'tss-collector@tsplus.local', strict_min_version: MIN_FIREFOX, data_collection_permissions: { required: ['none'] } },
  gecko_android: { strict_min_version: MIN_FIREFOX_ANDROID }
};
build('collector-firefox', collector, tool, fs.readdirSync(tool).filter((f) => f !== 'manifest.json'));
