import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import { Cairo, Inter } from 'next/font/google';
import './globals.css';
import { Providers } from '@/components/providers';
import { DEFAULT_LOCALE, LOCALE_COOKIE, THEME_COOKIE, dirOf, isLocale } from '@/lib/i18n';

const cairo = Cairo({ subsets: ['arabic', 'latin'], variable: '--font-ar', display: 'swap' });
const inter = Inter({ subsets: ['latin'], variable: '--font-latin', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'الميسر — El Moyaser', template: '%s · El Moyaser' },
  description: 'Shop and repair-workshop management: point of sale, repairs, stock, debts and cash.',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icons/app-icon-64.png', apple: '/icons/app-icon-256.png' }
};

export const viewport: Viewport = {
  themeColor: '#17234B',
  width: 'device-width',
  initialScale: 1
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const c = cookies();
  const raw = c.get(LOCALE_COOKIE)?.value;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const theme = c.get(THEME_COOKIE)?.value === 'dark' ? 'dark' : 'light';
  return (
    <html lang={locale} dir={dirOf(locale)} data-theme={theme} className={`${cairo.variable} ${inter.variable}`}>
      <body className="min-h-screen antialiased">
        <Providers locale={locale} theme={theme}>{children}</Providers>
      </body>
    </html>
  );
}
