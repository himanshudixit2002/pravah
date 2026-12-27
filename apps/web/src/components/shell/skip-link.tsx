import { getTranslations } from 'next-intl/server';

/** First focusable element: jumps keyboard users past the header to `#main-content`. */
export async function SkipLink() {
  const t = await getTranslations('common.a11y');
  return (
    <a
      href="#main-content"
      className="sr-only z-50 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
    >
      {t('skipToContent')}
    </a>
  );
}
