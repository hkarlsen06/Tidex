import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { MarketingLegalPage } from '@/components/MarketingLegalPage';
import { locales, type Locale } from '@/lib/i18n/config';
import { getMarketingDictionary } from '@/lib/i18n/dictionaries';
import { localizedPageMetadata } from '@/lib/metadata';

interface LegalRouteProps {
  params: Promise<{ locale: string }>;
}

/** The metadata and page of `/[locale]/privacy`, `/security` and `/terms`. */
export function legalRoute(variant: 'terms' | 'privacy' | 'security') {
  async function generateMetadata({ params }: LegalRouteProps): Promise<Metadata> {
    const { locale } = await params;
    if (!locales.includes(locale as Locale)) return {};

    const { meta } = getMarketingDictionary(locale as Locale).legal[variant];
    return localizedPageMetadata(locale as Locale, `/${variant}`, meta);
  }

  async function Page({ params }: LegalRouteProps) {
    const { locale } = await params;
    if (!locales.includes(locale as Locale)) notFound();

    return (
      <MarketingLegalPage
        locale={locale as Locale}
        dictionary={getMarketingDictionary(locale as Locale)}
        variant={variant}
      />
    );
  }

  return { generateMetadata, Page };
}
