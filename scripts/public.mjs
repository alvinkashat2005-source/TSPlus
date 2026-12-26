// Makes the copy of TS+ for the public GitHub account: node scripts/public.mjs -> dist/public and dist/tss-plus-public-<version>.zip
// It has the extension, its build script, the README and the privacy policy, and no
// history, tests or debugging tools. It stops if anything points back to this repository's owner.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist/public');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const f of ['src', 'icons', 'manifest.json', 'LICENSE', 'PRIVACY.md', 'scripts/build.mjs']) fs.cpSync(path.join(root, f), path.join(out, f), { recursive: true });

const pkg = JSON.parse(read('package.json'));
pkg.scripts = { build: pkg.scripts.build, 'lint:firefox': pkg.scripts['lint:firefox'] };
fs.writeFileSync(path.join(out, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`);

// The README without the parts about the tests and tools.
const parts = read('README.md').split(/^(?=## )/m);
for (const title of ['Testing', 'Known limits']) if (!parts.some((p) => p.startsWith(`## ${title}`))) throw new Error(`README.md has no "${title}"`);
fs.writeFileSync(path.join(out, 'README.md'), parts.filter((p) => !/^## (Testing|Known limits)/.test(p)).join('').replace(', unit tested in Node', ''));

const owner = (/github\.com[/:]([^/]+)\//.exec(execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: root, encoding: 'utf8' })) || execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: root, encoding: 'utf8' }).match(/([^/:]+)\/[^/]+$/))[1];
const private_ = [owner, ...owner.split(/[^a-z]+/i).filter((w) => w.length > 8), 'claude/', 'claude.ai', '/home/'];
const files = fs.readdirSync(out, { recursive: true }).filter((f) => fs.statSync(path.join(out, f)).isFile());
for (const f of files) {
  const text = fs.readFileSync(path.join(out, f), 'latin1').toLowerCase();
  const hit = private_.findIndex((w) => text.includes(w.toLowerCase()));
  if (hit >= 0) throw new Error(`${f} has something private in it (check ${hit + 1})`);
}
if (files.length > 100) throw new Error(`${files.length} files: GitHub's upload page takes 100 at a time`);

const zip = path.join(root, `dist/tss-plus-public-${pkg.version}.zip`);
fs.rmSync(zip, { force: true });
execFileSync('zip', ['-qr', '-X', zip, '.', '-x', '*.DS_Store'], { cwd: out });
console.log(`built dist/public (${files.length} files, nothing private) and ${path.relative(root, zip)}`);
