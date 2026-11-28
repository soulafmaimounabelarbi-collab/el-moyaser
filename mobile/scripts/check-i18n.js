#!/usr/bin/env node
// Fails when a text key used in src/ has no translation (phone dictionary or desktop dictionary).
'use strict';
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'src');
const mobileSrc = fs.readFileSync(path.join(SRC, 'i18n', 'mobile.js'), 'utf8');
const mobileKeys = new Set([...mobileSrc.matchAll(/^\s+([a-z0-9_]+): \[/gm)].map((m) => `m.${m[1]}`));
const desktop = require(path.join(SRC, 'generated', 'desktopLocales.json'));

// Keys built at run time: t(`m.status_${status}`) and similar
const FAMILIES = {
  status_: ['received', 'checking', 'repairing', 'ready', 'delivered', 'cancelled'],
  terms_: ['on_delivery', 'advance_balance', 'full_upfront', 'installments', 'credit', 'custom'],
  role_: ['admin', 'cashier', 'technician'],
  priority_: ['low', 'normal', 'high', 'urgent'],
  cond_: ['excellent', 'good', 'fair', 'poor'],
  move_: ['in', 'out', 'adjustment'],
  cash_: ['open_shift', 'close_shift', 'sale', 'refund', 'deposit', 'withdrawal', 'adjustment'],
  printer_: ['system', 'escpos', 'star'],
  backup_: ['daily', 'weekly', 'disabled']
};
const DESKTOP_FAMILIES = {
  nav_: ['dashboard', 'pos', 'customers', 'debts', 'exchanges', 'repairs', 'inventory', 'inventory_movements', 'suppliers', 'cash', 'reports', 'zakat', 'settings', 'backup']
};

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === 'generated' ? [] : walk(p);
    return e.name.endsWith('.js') ? [p] : [];
  });
}

const missing = new Set();
for (const file of walk(SRC)) {
  const code = fs.readFileSync(file, 'utf8');
  for (const m of code.matchAll(/\bt\(\s*'(m\.[a-z0-9_]+)'/g)) if (!mobileKeys.has(m[1])) missing.add(`${m[1]}  (${path.relative(SRC, file)})`);
  for (const m of code.matchAll(/\bt\(\s*`m\.([a-z_]+)\$\{/g)) {
    const fam = FAMILIES[m[1]];
    if (!fam) { missing.add(`m.${m[1]}*  unknown family (${path.relative(SRC, file)})`); continue; }
    for (const v of fam) if (!mobileKeys.has(`m.${m[1]}${v}`)) missing.add(`m.${m[1]}${v}`);
  }
  for (const m of code.matchAll(/\bt\(\s*`(nav_|rpi_e_)\$\{/g)) {
    if (m[1] === 'nav_') for (const v of DESKTOP_FAMILIES.nav_) for (const l of ['ar', 'fr', 'en']) if (!desktop[l][`nav_${v}`]) missing.add(`nav_${v} [${l}]`);
  }
}
if (missing.size) {
  console.error(`Missing translations (${missing.size}):\n  ${[...missing].sort().join('\n  ')}`);
  process.exit(1);
}
console.log(`i18n ok: ${mobileKeys.size} phone keys in ar/fr/en, all keys used in src/ are defined`);
