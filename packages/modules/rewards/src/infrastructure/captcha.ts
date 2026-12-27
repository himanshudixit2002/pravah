import { CommonErrors, err, ok, type AsyncResult } from '@pravah/kernel';
import { z } from 'zod';
import { type CaptchaOutcome, type CaptchaVerifier } from '../domain/ports';

/** The slice of `fetch` the verifier needs (typed here: library packages compile without DOM types). */
export type FetchLike = (
  url: string,
  init: { method: 'POST'; headers: Record<string, string>; body: string },
) => Promise<{ readonly ok: boolean; readonly status: number; json(): Promise<unknown> }>;

export const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

const SiteverifySchema = z.object({
  success: z.boolean(),
  'error-codes': z.array(z.string()).default([]),
});

function globalFetch(): FetchLike {
  const f = (globalThis as { fetch?: FetchLike }).fetch;
  if (!f) throw new Error('TurnstileVerifier needs fetch: pass one explicitly on this runtime');
  return f;
}

/**
 * Cloudflare Turnstile server-side verification (SPEC: CAPTCHA on public claim forms). The secret
 * (`TURNSTILE_SECRET_KEY`) stays on the server; a network or HTTP failure is `UNEXPECTED` (the claim is
 * not refused as if the person failed the challenge).
 */
export class TurnstileVerifier implements CaptchaVerifier {
  private readonly fetcher: FetchLike;

  constructor(
    private readonly secretKey: string,
    fetcher?: FetchLike,
    private readonly url: string = TURNSTILE_VERIFY_URL,
  ) {
    if (secretKey.trim() === '') throw new Error('TurnstileVerifier needs a secret key');
    this.fetcher = fetcher ?? globalFetch();
  }

  async verify(token: string, remoteIp: string | null): AsyncResult<CaptchaOutcome> {
    const form = [`secret=${encodeURIComponent(this.secretKey)}`, `response=${encodeURIComponent(token)}`];
    if (remoteIp !== null) form.push(`remoteip=${encodeURIComponent(remoteIp)}`);
    let body: unknown;
    try {
      const response = await this.fetcher(this.url, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: form.join('&'),
      });
      if (!response.ok) return err(CommonErrors.Unexpected({ captcha: 'turnstile', status: response.status }));
      body = await response.json();
    } catch (cause) {
      return err(CommonErrors.Unexpected({ captcha: 'turnstile', message: String(cause) }));
    }
    const parsed = SiteverifySchema.safeParse(body);
    if (!parsed.success) return err(CommonErrors.Unexpected({ captcha: 'turnstile', reason: 'unexpected response' }));
    return ok({ success: parsed.data.success, errorCodes: parsed.data['error-codes'] });
  }
}
