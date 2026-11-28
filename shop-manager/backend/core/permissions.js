// GENERATED from packages/core/src by scripts/copy-to-desktop.js. Edit the original, not this copy.
'use strict';
// =============================================================================
// Screens and account permissions, shared by desktop and phone.
// Stored in users.permissions as a JSON array of page keys (NULL = every page
// except the manager-only ones), exactly as the desktop already does. The users
// table is synced, so an account sees the same screens on every device.
// =============================================================================

// Pages a manager can grant (same keys as the desktop sidebar)
const PAGES = [
  'dashboard', 'pos', 'customers', 'debts', 'exchanges', 'repairs',
  'inventory', 'inventory_movements', 'suppliers', 'cash', 'reports', 'zakat', 'settings', 'backup'
];

// Never grantable: manager (role "admin") only
const MANAGER_ONLY = ['users', 'devices'];

// Ready-made sets offered when creating an account
const ROLE_TEMPLATES = {
  cashier: ['dashboard', 'pos', 'customers', 'debts', 'exchanges', 'cash'],
  technician: ['dashboard', 'repairs', 'inventory', 'customers']
};

const ROLES = ['admin', 'cashier', 'technician'];

function parsePermissions(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (Array.isArray(raw)) return raw.filter((p) => PAGES.includes(p));
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((p) => PAGES.includes(p)) : null;
  } catch (_) {
    return null;
  }
}

/** Same rule as the desktop App.canSee() */
function canSee(user, page) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (MANAGER_ONLY.includes(page)) return false;
  const p = parsePermissions(user.permissions);
  return !Array.isArray(p) || p.includes(page);
}

function templateFor(role) {
  return ROLE_TEMPLATES[role] ? [...ROLE_TEMPLATES[role]] : null;
}

module.exports = { PAGES, MANAGER_ONLY, ROLE_TEMPLATES, ROLES, parsePermissions, canSee, templateFor };
