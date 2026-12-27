'use client';

import { Checkbox } from '@pravah/ui-web/components/checkbox';
import Script from 'next/script';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';

/** The token the mock widget hands out; the rewards module's `MockCaptchaVerifier` accepts it. */
export const MOCK_CAPTCHA_TOKEN = 'mock-turnstile-token';
const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

interface TurnstileApi {
  render(
    container: HTMLElement,
    options: {
      readonly sitekey: string;
      readonly callback: (token: string) => void;
      readonly 'expired-callback': () => void;
      readonly 'error-callback': () => void;
      readonly language?: string;
    },
  ): string;
  remove(widgetId: string): void;
}

function turnstileApi(): TurnstileApi | null {
  const candidate = (window as Window & { turnstile?: TurnstileApi }).turnstile;
  return candidate ?? null;
}

export interface TurnstileWidgetProps {
  /** `TURNSTILE_SITE_KEY`; without it the widget is a clearly labelled mock checkbox. */
  readonly siteKey: string | null;
  /** The page's CSP nonce, for the Turnstile script. */
  readonly nonce?: string;
  readonly locale: string;
  readonly onToken: (token: string | null) => void;
}

function RealTurnstile({ siteKey, nonce, locale, onToken }: TurnstileWidgetProps & { readonly siteKey: string }) {
  const t = useTranslations('public.claim.captcha');
  const container = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed' | 'expired'>('loading');
  const render = useCallback(() => {
    const api = turnstileApi();
    if (!api || !container.current || container.current.childElementCount > 0) return;
    api.render(container.current, {
      sitekey: siteKey,
      language: locale,
      callback: (token) => {
        setState('ready');
        onToken(token);
      },
      'expired-callback': () => {
        setState('expired');
        onToken(null);
      },
      'error-callback': () => {
        setState('failed');
        onToken(null);
      },
    });
  }, [siteKey, locale, onToken]);

  useEffect(() => {
    render();
  }, [render]);

  return (
    <div className="space-y-2">
      <Script src={SCRIPT_URL} strategy="afterInteractive" nonce={nonce} onReady={render} onError={() => setState('failed')} />
      <div ref={container} />
      {state === 'loading' ? <p className="text-xs text-muted-foreground">{t('loading')}</p> : null}
      {state === 'failed' ? <p role="alert" className="text-xs text-destructive">{t('failed')}</p> : null}
      {state === 'expired' ? <p role="alert" className="text-xs text-destructive">{t('expired')}</p> : null}
    </div>
  );
}

function MockTurnstile({ onToken }: Pick<TurnstileWidgetProps, 'onToken'>) {
  const t = useTranslations('public.claim.captcha');
  const [checked, setChecked] = useState(false);
  return (
    <div className="rounded-lg border border-dashed border-border bg-muted/40 p-3">
      <Checkbox
        checked={checked}
        label={t('mockLabel')}
        description={t('mockHint')}
        onCheckedChange={(value) => {
          const next = value === true;
          setChecked(next);
          onToken(next ? MOCK_CAPTCHA_TOKEN : null);
        }}
      />
    </div>
  );
}

/**
 * CAPTCHA for public claim forms (SPEC "Anti-fraud"): the real Cloudflare Turnstile widget when a
 * site key is configured, otherwise a mock checkbox that says it is a test (the server's mock
 * verifier is chosen by the same configuration).
 */
export function TurnstileWidget(props: TurnstileWidgetProps) {
  return props.siteKey ? <RealTurnstile {...props} siteKey={props.siteKey} /> : <MockTurnstile onToken={props.onToken} />;
}
