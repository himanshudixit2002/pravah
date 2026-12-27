import { createAppEnv } from './env-schema';

/**
 * The validated environment. Imported by `next.config.ts`, so `next dev`, `next build` and
 * `next start` refuse to run with a missing or malformed variable. Each key is listed explicitly:
 * Next.js inlines `process.env.NEXT_PUBLIC_*` only when it sees the full property access.
 */
export const env = createAppEnv({
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  APP_ENV: process.env.APP_ENV,
  PAYMENT_PROVIDER: process.env.PAYMENT_PROVIDER,
  RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID,
  RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET,
  RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET,
  PUSH_PROVIDER: process.env.PUSH_PROVIDER,
  EXPO_ACCESS_TOKEN: process.env.EXPO_ACCESS_TOKEN,
  EMAIL_PROVIDER: process.env.EMAIL_PROVIDER,
  SMS_PROVIDER: process.env.SMS_PROVIDER,
  WHATSAPP_PROVIDER: process.env.WHATSAPP_PROVIDER,
  TURNSTILE_SITE_KEY: process.env.TURNSTILE_SITE_KEY,
  TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY,
  SENTRY_DSN: process.env.SENTRY_DSN,
  ANALYTICS_PROVIDER: process.env.ANALYTICS_PROVIDER,
  QR_SIGNING_SECRET: process.env.QR_SIGNING_SECRET,
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
  NEXT_PUBLIC_DEFAULT_LOCALE: process.env.NEXT_PUBLIC_DEFAULT_LOCALE,
  NEXT_PUBLIC_RAZORPAY_KEY_ID: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
  NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN,
});
