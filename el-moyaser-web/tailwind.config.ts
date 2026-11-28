import type { Config } from 'tailwindcss';

// Colours are CSS variables (src/app/globals.css) so light/dark themes switch in one place.
const v = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  content: ['./src/**/*.{ts,tsx}'],
  // classes built at runtime (status colours, stat tones)
  safelist: [
    { pattern: /^(bg|text|border)-st-(received|checking|repairing|ready|delivered|cancelled)(\/(10|15|20))?$/ },
    { pattern: /^(bg|text)-(primary|success|warning|danger|info)(\/10)?$/ }
  ],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        bg: v('bg'), surface: v('surface'), 'surface-2': v('surface-2'), border: v('border'),
        ink: v('ink'), muted: v('muted'), subtle: v('subtle'),
        primary: v('primary'), 'primary-ink': v('primary-ink'), navy: v('navy'),
        success: v('success'), warning: v('warning'), danger: v('danger'), info: v('info'),
        st: { received: v('st-received'), checking: v('st-checking'), repairing: v('st-repairing'),
              ready: v('st-ready'), delivered: v('st-delivered'), cancelled: v('st-cancelled') }
      },
      fontFamily: {
        ar: ['var(--font-ar)', 'Tahoma', 'sans-serif'],
        latin: ['var(--font-latin)', 'system-ui', 'Segoe UI', 'sans-serif']
      },
      borderRadius: { xl: '14px', '2xl': '18px' },
      boxShadow: { card: '0 1px 2px rgb(15 23 42 / 0.04), 0 4px 14px rgb(15 23 42 / 0.05)' }
    }
  },
  plugins: []
} satisfies Config;
