import type { ReactNode } from 'react';
import { RootShell, rootMetadata, rootViewport } from '@/components/RootShell';
import { locales } from '@/lib/i18n/config';

export const metadata = rootMetadata;
export const viewport = rootViewport;

/** Builds every page below for each locale. */
export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;

  return <RootShell lang={locale === 'no' ? 'no' : 'en'}>{children}</RootShell>;
}
