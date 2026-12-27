import { describe, expect, it } from 'vitest';
import { createAppEnv, InvalidEnvironmentError, type EnvSource } from './env-schema';

const valid: EnvSource = {
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  APP_ENV: 'local',
  PAYMENT_PROVIDER: 'mock',
  RAZORPAY_KEY_ID: '',
  RAZORPAY_KEY_SECRET: '',
  RAZORPAY_WEBHOOK_SECRET: '',
  PUSH_PROVIDER: undefined,
  EXPO_ACCESS_TOKEN: '',
  EMAIL_PROVIDER: 'mock',
  SMS_PROVIDER: 'mock',
  WHATSAPP_PROVIDER: 'mock',
  TURNSTILE_SITE_KEY: '',
  TURNSTILE_SECRET_KEY: '',
  SENTRY_DSN: '',
  ANALYTICS_PROVIDER: 'mock',
  QR_SIGNING_SECRET: 'local-dev-qr-signing-secret-change-me',
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
  NEXT_PUBLIC_APP_URL: 'http://localhost:3000',
  NEXT_PUBLIC_DEFAULT_LOCALE: 'en-IN',
  NEXT_PUBLIC_RAZORPAY_KEY_ID: '',
  NEXT_PUBLIC_SENTRY_DSN: '',
};

function failure(source: EnvSource, isServer = true): InvalidEnvironmentError {
  try {
    createAppEnv(source, { isServer });
  } catch (error) {
    if (error instanceof InvalidEnvironmentError) return error;
    throw error;
  }
  throw new Error('expected the environment to be rejected');
}

describe('createAppEnv', () => {
  it('accepts the local example and applies defaults; blank keys mean mock adapters', () => {
    const env = createAppEnv({ ...valid }, { isServer: true });
    expect(env.PUSH_PROVIDER).toBe('mock');
    expect(env.RAZORPAY_KEY_ID).toBeUndefined();
    expect(env.SENTRY_DSN).toBeUndefined();
    expect(env.NEXT_PUBLIC_DEFAULT_LOCALE).toBe('en-IN');
  });

  it('names every missing or malformed variable and points at .env.example', () => {
    const error = failure({
      ...valid,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: '',
      NEXT_PUBLIC_APP_URL: 'nope',
      QR_SIGNING_SECRET: 'short',
    });
    expect(error.problems.join('\n')).toMatch(/NEXT_PUBLIC_SUPABASE_ANON_KEY/);
    expect(error.problems.join('\n')).toMatch(/NEXT_PUBLIC_APP_URL/);
    expect(error.problems.join('\n')).toMatch(/QR_SIGNING_SECRET/);
    expect(error.message).toContain('.env.example');
  });

  it('requires every Razorpay key once Razorpay is chosen', () => {
    const error = failure({
      ...valid,
      PAYMENT_PROVIDER: 'razorpay',
      RAZORPAY_KEY_ID: 'rzp_test_1',
    });
    const text = error.problems.join('\n');
    expect(text).toMatch(/RAZORPAY_KEY_SECRET: required when PAYMENT_PROVIDER=razorpay/);
    expect(text).toMatch(/RAZORPAY_WEBHOOK_SECRET/);
    expect(text).not.toMatch(/^\s*- RAZORPAY_KEY_ID:/m);
  });

  it('rejects unknown providers', () => {
    expect(failure({ ...valid, PUSH_PROVIDER: 'pigeon' }).problems.join('\n')).toMatch(
      /PUSH_PROVIDER/,
    );
  });

  it('validates only public variables in the browser', () => {
    const env = createAppEnv(
      { ...valid, SUPABASE_SERVICE_ROLE_KEY: undefined },
      { isServer: false },
    );
    expect(env.NEXT_PUBLIC_SUPABASE_URL).toBe('http://127.0.0.1:54321');
  });
});
