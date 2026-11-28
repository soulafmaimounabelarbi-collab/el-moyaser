'use client';
import Link from 'next/link';
import { PublicHeader } from '@/components/public-header';
import { useI18n } from '@/components/providers';
import { Icon } from '@/components/ui';

export default function Landing() {
  const { t } = useI18n();
  const features: [string, string][] = [['cart', 'landing_f1'], ['wrench', 'landing_f2'], ['chart', 'landing_f3']];
  return (
    <div className="min-h-screen">
      <PublicHeader />
      <main className="mx-auto max-w-6xl px-4 pb-16 pt-8">
        <section className="grid items-center gap-10 lg:grid-cols-2">
          <div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/logo.svg" alt="El Moyaser" className="mb-6 h-16 w-auto dark:hidden" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/logo-white.svg" alt="El Moyaser" className="mb-6 hidden h-16 w-auto dark:block" />
            <h1 className="sr-only">{t('landing_title')}</h1>
            {/* Subtitle kept verbatim as requested (Arabic in every interface language) */}
            <p lang="ar" dir="rtl" className="font-ar text-xl leading-loose text-muted">{t('landing_subtitle')}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/signup" className="btn btn-primary min-h-[48px] px-6 text-base">{t('landing_cta_signup')}</Link>
              <Link href="/login" className="btn btn-secondary min-h-[48px] px-6 text-base">{t('landing_cta_login')}</Link>
            </div>
          </div>
          <div className="card grid place-items-center bg-gradient-to-br from-[#263A7A] to-[#121B3D] p-10">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/app-icon-512.png" alt="" width={260} height={260} className="drop-shadow-2xl" />
          </div>
        </section>
        <section className="mt-14 grid gap-4 md:grid-cols-3" aria-label={t('app_tagline')}>
          {features.map(([icon, key]) => (
            <div key={key} className="card flex gap-3 p-5">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Icon name={icon} size={22} /></span>
              <p className="font-semibold">{t(key)}</p>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}
