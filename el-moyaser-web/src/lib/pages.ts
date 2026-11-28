// The 15 pages, in side-menu order. key = permission key used by the database (app.can).
export interface PageDef { key: string; path: string; icon: string; label: string; shortcut?: string }

export const PAGES: PageDef[] = [
  { key: 'dashboard', path: '/app', icon: 'dashboard', label: 'nav_dashboard' },
  { key: 'pos', path: '/app/pos', icon: 'cart', label: 'nav_pos', shortcut: 'F2' },
  { key: 'repairs', path: '/app/repairs', icon: 'wrench', label: 'nav_repairs', shortcut: 'F4' },
  { key: 'inventory', path: '/app/inventory', icon: 'box', label: 'nav_inventory', shortcut: 'F3' },
  { key: 'stock_log', path: '/app/stock-log', icon: 'file', label: 'nav_stock_log' },
  { key: 'customers', path: '/app/customers', icon: 'users', label: 'nav_customers' },
  { key: 'debts', path: '/app/debts', icon: 'card', label: 'nav_debts' },
  { key: 'trade_in', path: '/app/trade-in', icon: 'refresh', label: 'nav_trade_in' },
  { key: 'suppliers', path: '/app/suppliers', icon: 'truck', label: 'nav_suppliers' },
  { key: 'cash', path: '/app/cash', icon: 'cash', label: 'nav_cash', shortcut: 'F7' },
  { key: 'reports', path: '/app/reports', icon: 'chart', label: 'nav_reports', shortcut: 'F9' },
  { key: 'zakat', path: '/app/zakat', icon: 'star', label: 'nav_zakat' },
  { key: 'users', path: '/app/users', icon: 'user', label: 'nav_users' },
  { key: 'settings', path: '/app/settings', icon: 'settings', label: 'nav_settings' },
  { key: 'backup', path: '/app/backup', icon: 'database', label: 'nav_backup' }
];

export const GRANTABLE = PAGES.map((p) => p.key).filter((k) => k !== 'users' && k !== 'backup');

/** Same rule as app.can() in the database (the UI only hides what the server already refuses). */
export function canSee(role: string, pages: string[] | null, page: string): boolean {
  if (role === 'manager') return true;
  if (page === 'users' || page === 'backup') return false;
  return pages === null || pages.includes(page);
}

export function pageForPath(pathname: string): PageDef | undefined {
  const exact = PAGES.find((p) => p.path === pathname);
  if (exact) return exact;
  return PAGES.filter((p) => p.path !== '/app' && pathname.startsWith(p.path + '/'))[0];
}

/** F-key shortcuts. F2/F4/F9 have no browser default; F3 (find next) and F7 (caret browsing) are overridden only inside the app. */
export const SHORTCUTS: Record<string, string> = { F2: 'pos', F3: 'inventory', F4: 'repairs', F7: 'cash', F9: 'reports' };
