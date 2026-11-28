// Shop address: <slug>.<ROOT_DOMAIN> (development: <slug>.localhost:3000).
// The slug only chooses which of the user's workspaces opens; access is enforced by RLS.
const RESERVED = new Set(['www', 'app', 'api', 'admin', 'mail', 'static']);
export const SHOP_COOKIE = 'em_shop';
export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$/;

export function slugFromHost(host: string | null | undefined, rootDomain: string): string | null {
  if (!host) return null;
  const h = host.split(':')[0].toLowerCase();
  const root = rootDomain.split(':')[0].toLowerCase();
  if (h === root || !h.endsWith('.' + root)) return null;
  const sub = h.slice(0, -(root.length + 1));
  if (!sub || sub.includes('.') || RESERVED.has(sub)) return null;
  return SLUG_RE.test(sub) ? sub : null;
}

/** Address of a shop's workspace, e.g. https://demo.elmoyaser.app/app */
export function shopUrl(slug: string, path = '/app'): string {
  const root = process.env.NEXT_PUBLIC_ROOT_DOMAIN || 'localhost:3000';
  const proto = root.startsWith('localhost') ? 'http' : 'https';
  return `${proto}://${slug}.${root}${path}`;
}

/** Staff sign in with a username; the auth account uses a per-shop synthetic address. */
export const staffEmail = (username: string, slug: string) =>
  `${username.trim().toLowerCase()}.${slug}@staff.elmoyaser.app`;
