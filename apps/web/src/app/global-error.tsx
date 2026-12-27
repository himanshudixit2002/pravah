'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { errorDigest, type RouteErrorProps } from '@/components/states/route-error';
import { LOCALE_COOKIE, type AppLocale } from '@/i18n/config';
import { negotiateLocale } from '@/i18n/negotiate';

interface GlobalErrorCopy {
  readonly title: string;
  readonly description: string;
  readonly retry: string;
}

/**
 * Loaded on demand: this boundary ships with every page, so importing the catalogs statically
 * would add both of them to every page's JavaScript.
 */
function loadCopy(locale: AppLocale): Promise<GlobalErrorCopy> {
  return locale === 'hi-IN'
    ? import('../../messages/hi-IN.json').then((loaded) => loaded.default.common.globalError)
    : import('../../messages/en-IN.json').then((loaded) => loaded.default.common.globalError);
}

function readLocale(): AppLocale {
  const cookie = document.cookie
    .split('; ')
    .find((entry) => entry.startsWith(`${LOCALE_COOKIE}=`))
    ?.slice(LOCALE_COOKIE.length + 1);
  return negotiateLocale({ cookie, acceptLanguage: navigator.languages.join(',') });
}

const subscribe = () => () => undefined;
const serverLocale = (): AppLocale => 'en-IN';

/**
 * Replaces the root layout when it fails, so no providers, fonts or theme exist here: plain
 * markup with inline styles, the copy picked from the locale cookie in the browser.
 */
export default function GlobalError({ error, retry }: RouteErrorProps) {
  const locale = useSyncExternalStore(subscribe, readLocale, serverLocale);
  const [copy, setCopy] = useState<GlobalErrorCopy | null>(null);
  useEffect(() => {
    let active = true;
    void loadCopy(locale).then((loaded) => {
      if (active) setCopy(loaded);
    });
    return () => {
      active = false;
    };
  }, [locale]);
  const digest = errorDigest(error);
  return (
    <html lang={locale}>
      <body style={{ fontFamily: 'system-ui, sans-serif', margin: 0 }}>
        <main
          aria-busy={copy === null}
          style={{
            minHeight: '100dvh',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '1rem',
            padding: '1.5rem',
            textAlign: 'center',
          }}
        >
          {copy ? (
            <>
              <title>{copy.title}</title>
              <h1 style={{ fontSize: '1.5rem', margin: 0 }}>{copy.title}</h1>
              <p style={{ maxWidth: '32rem', margin: 0, color: '#57534e' }}>{copy.description}</p>
            </>
          ) : null}
          {digest ? <code style={{ fontSize: '0.75rem', color: '#78716c' }}>{digest}</code> : null}
          <button
            type="button"
            onClick={() => retry()}
            style={{
              padding: '0.625rem 1.25rem',
              borderRadius: '0.5rem',
              border: 'none',
              background: '#1c6057',
              color: '#ffffff',
              fontSize: '1rem',
              cursor: 'pointer',
            }}
          >
            {copy ? copy.retry : '↻'}
          </button>
        </main>
      </body>
    </html>
  );
}
