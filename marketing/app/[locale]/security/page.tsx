import { locales } from '@/lib/i18n/config';
import { legalRoute } from '@/lib/legalRoute';

export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

const { generateMetadata, Page } = legalRoute('security');

export { generateMetadata };
export default Page;
