import { cookies, headers } from 'next/headers';
import { getRequestConfig } from 'next-intl/server';
import { DEFAULT_TIME_ZONE, LOCALE_COOKIE } from './config';
import { intlFormats } from './formats';
import { loadMessages } from './messages';
import { negotiateLocale } from './negotiate';

/**
 * next-intl request configuration (registered by the plugin in `next.config.ts`). The locale comes
 * from the cookie the proxy writes on first visit, falling back to `Accept-Language`.
 */
export default getRequestConfig(async () => {
  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
  const locale = negotiateLocale({
    cookie: cookieStore.get(LOCALE_COOKIE)?.value,
    acceptLanguage: headerStore.get('accept-language'),
  });
  return {
    locale,
    messages: await loadMessages(locale),
    timeZone: DEFAULT_TIME_ZONE,
    formats: intlFormats,
  };
});
