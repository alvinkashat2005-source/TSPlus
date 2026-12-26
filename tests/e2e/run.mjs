// Runs every Chromium test at once, each in its own browser, and prints them one after the other.
// Usage: node tests/e2e/run.mjs [screenshotDir]
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const TESTS = ['desktop', 'pages', 'glitch', 'phone', 'ratings', 'pass', 'enroll-safety', 'settings', 'loops', 'session', 'planner', 'reminders', 'reuse', 'update', 'tea', 'edges', 'clashes', 'trouble', 'welcome'];
const run = (name) => new Promise((resolve) => {
  const began = Date.now();
  let out = '';
  const p = spawn(process.execPath, [path.join(here, `${name}.mjs`), ...process.argv.slice(2)]);
  p.stdout.on('data', (d) => { out += d; });
  p.stderr.on('data', (d) => { out += d; });
  p.on('close', (code) => {
    console.log(`\n===== ${name} (${Math.round((Date.now() - began) / 1000)}s) =====\n${out.trim()}`);
    resolve(code);
  });
});
const codes = await Promise.all(TESTS.map(run));
const bad = TESTS.filter((_, i) => codes[i] !== 0);
console.log(bad.length ? `\nFailed: ${bad.join(', ')}` : '\nAll tests passed');
process.exit(bad.length ? 1 : 0);
