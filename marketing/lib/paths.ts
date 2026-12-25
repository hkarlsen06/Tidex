import { type Locale } from '@/lib/i18n/config';

export function buildLocalizedMarketingPath(locale: Locale, path = '') {
  return `/${locale}${path}`;
}
