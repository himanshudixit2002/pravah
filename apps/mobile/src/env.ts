import { z } from 'zod';

/** Blank values in `.env.local` mean "not configured" (the matching adapter stays a mock). */
const blankAsUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const optionalString = z.preprocess(blankAsUndefined, z.string().trim().min(1).optional());
const optionalUrl = z.preprocess(blankAsUndefined, z.url().optional());
const optionalUuid = z.preprocess(blankAsUndefined, z.uuid().optional());

/**
 * Every variable the app reads. Only `EXPO_PUBLIC_*` values reach the bundle; secrets never do.
 * Keep `.env.example` in step with this schema.
 */
export const EnvSchema = z.object({
  /** Supabase project URL (local: http://127.0.0.1:54321). */
  EXPO_PUBLIC_SUPABASE_URL: z.url(),
  /** Supabase anon key: public by design, RLS protects the data. */
  EXPO_PUBLIC_SUPABASE_ANON_KEY: z.string().trim().min(1),
  /** Web origin: universal links, invoice PDF downloads and share links point here. */
  EXPO_PUBLIC_APP_URL: z.url(),
  /** Razorpay checkout key; blank keeps the mock payment sheet. */
  EXPO_PUBLIC_RAZORPAY_KEY_ID: optionalString,
  /** Error tracking DSN; blank keeps the console reporter (see NEEDS.md). */
  EXPO_PUBLIC_SENTRY_DSN: optionalUrl,
  /** EAS project id: required for Expo push tokens and OTA updates; blank disables both. */
  EXPO_PUBLIC_EAS_PROJECT_ID: optionalUuid,
});

export type Env = z.infer<typeof EnvSchema>;

export type EnvSource = Readonly<Record<keyof Env, string | undefined>>;

/** Validates the environment; a misconfigured build fails at launch with every problem listed. */
export function parseEnv(source: EnvSource): Env {
  const parsed = EnvSchema.safeParse(source);
  if (parsed.success) return parsed.data;
  const problems = parsed.error.issues
    .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
    .join('; ');
  throw new Error(
    `Invalid app environment: ${problems}. Copy apps/mobile/.env.example to .env.local (or set the EAS environment variables) and rebuild.`,
  );
}

/**
 * Expo inlines `process.env.EXPO_PUBLIC_*` only for static member expressions, so each variable is
 * read by name; a loop or destructuring would ship `undefined`.
 */
export function readEnvSource(): EnvSource {
  return {
    EXPO_PUBLIC_SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL,
    EXPO_PUBLIC_SUPABASE_ANON_KEY: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
    EXPO_PUBLIC_APP_URL: process.env.EXPO_PUBLIC_APP_URL,
    EXPO_PUBLIC_RAZORPAY_KEY_ID: process.env.EXPO_PUBLIC_RAZORPAY_KEY_ID,
    EXPO_PUBLIC_SENTRY_DSN: process.env.EXPO_PUBLIC_SENTRY_DSN,
    EXPO_PUBLIC_EAS_PROJECT_ID: process.env.EXPO_PUBLIC_EAS_PROJECT_ID,
  };
}

let cached: Env | null = null;

/** The validated environment, parsed once on first use (the composition root calls it at startup). */
export function getEnv(): Env {
  cached ??= parseEnv(readEnvSource());
  return cached;
}
