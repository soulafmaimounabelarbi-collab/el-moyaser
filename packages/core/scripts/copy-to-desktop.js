#!/usr/bin/env node
// Copies the shared core into the desktop app, because electron-builder only
// packages files inside shop-manager/. The phone app imports packages/core
// directly through Metro, so both run the same source.
//
//   node scripts/copy-to-desktop.js          copy
//   node scripts/copy-to-desktop.js --check  fail if the desktop copy is out of date (CI / tests)
'use strict';
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'src');
const DESKTOP = path.join(__dirname, '..', '..', '..', 'shop-manager');
const TARGETS = [
  { dir: path.join(DESKTOP, 'backend', 'core'), files: null }, // every file
  { dir: path.join(DESKTOP, 'src', 'renderer', 'js', 'lib'), files: ['words.js'], rename: { 'words.js': 'moyaser-words.js' } }
];
const HEADER = '// GENERATED from packages/core/src by scripts/copy-to-desktop.js. Edit the original, not this copy.\n';

const check = process.argv.includes('--check');
const files = fs.readdirSync(SRC).filter((f) => f.endsWith('.js'));
let stale = 0;

for (const target of TARGETS) {
  if (!check) fs.mkdirSync(target.dir, { recursive: true });
  for (const f of target.files || files) {
    const name = (target.rename && target.rename[f]) || f;
    const want = HEADER + fs.readFileSync(path.join(SRC, f), 'utf8');
    const dest = path.join(target.dir, name);
    const have = fs.existsSync(dest) ? fs.readFileSync(dest, 'utf8') : null;
    if (have === want) continue;
    if (check) {
      console.error(`out of date: ${path.relative(DESKTOP, dest)}`);
      stale++;
    } else {
      fs.writeFileSync(dest, want);
      console.log(`copied ${f} -> ${path.relative(DESKTOP, dest)}`);
    }
  }
}
if (check && stale) {
  console.error('Run: npm run copy-to-desktop (in packages/core)');
  process.exit(1);
}
if (check) console.log('desktop copy of the core is up to date');
