#!/usr/bin/env node
// Runs the end-to-end sync test with Electron's Node, because the desktop's better-sqlite3
// is compiled for Electron (same binary the installed program uses).
'use strict';
const path = require('path');
const { spawnSync } = require('child_process');

const electron = require(path.join(__dirname, '..', 'shop-manager', 'node_modules', 'electron'));
const res = spawnSync(electron, [path.join(__dirname, 'e2e', 'sync.e2e.test.js')], {
  stdio: 'inherit',
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
});
process.exit(res.status ?? 1);
