import { createEnv } from '@t3-oss/env-nextjs';
import { z } from 'zod';

/**
 * Every variable in `.env.example`, validated with Zod. Server variables never reach the browser;
 * `NEXT_PUBLIC_*` ones are inlined at build time. Blank values count as unset, so an empty provider
 * key keeps the mock adapter. Switching a service from mock to real needs only these variables.
 */

const optionalSecret = z.string().min(1).optional();

export const serverSchema = {
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  APP_ENV: z.enum(['local', 'test', 'staging', 'production']).default('local'),
  PAYMENT_PROVIDER: z.enum(['mock', 'razorpay']).default('mock'),
  RAZORPAY_KEY_ID: optionalSecret,
  RAZORPAY_KEY_SECRET: optionalSecret,
  RAZORPAY_WEBHOOK_SECRET: optionalSecret,
  PUSH_PROVIDER: z.enum(['mock', 'expo']).default('mock'),
  EXPO_ACCESS_TOKEN: optionalSecret,
  EMAIL_PROVIDER: z.enum(['mock']).default('mock'),
  SMS_PROVIDER: z.enum(['mock']).default('mock'),
  WHATSAPP_PROVIDER: z.enum(['mock']).default('mock'),
  TURNSTILE_SITE_KEY: optionalSecret,
  TURNSTILE_SECRET_KEY: optionalSecret,
  SENTRY_DSN: z.url().optional(),
  ANALYTICS_PROVIDER: z.enum(['mock', 'vercel']).default('mock'),
  QR_SIGNING_SECRET: z.string().min(16),
};

export const clientSchema = {
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  NEXT_PUBLIC_APP_URL: z.url(),
  NEXT_PUBLIC_DEFAULT_LOCALE: z.enum(['en-IN', 'hi-IN']).default('en-IN'),
  NEXT_PUBLIC_RAZORPAY_KEY_ID: optionalSecret,
  NEXT_PUBLIC_SENTRY_DSN: z.url().optional(),
};

type ServerShape = typeof serverSchema;
type ClientShape = typeof clientSchema;

/** Every variable the app reads, each mapped explicitly so Next.js can inline the public ones. */
export type EnvSource = Record<keyof ServerShape | keyof ClientShape, string | undefined>;

interface ProviderRule {
  readonly when: (env: Record<string, unknown>) => boolean;
  readonly requires: readonly string[];
  readonly reason: string;
}

/** Real providers need their keys: a half-configured provider must fail at startup, not at checkout. */
const PROVIDER_RULES: readonly ProviderRule[] = [
  {
    when: (env) => env.PAYMENT_PROVIDER === 'razorpay',
    requires: [
      'RAZORPAY_KEY_ID',
      'RAZORPAY_KEY_SECRET',
      'RAZORPAY_WEBHOOK_SECRET',
      'NEXT_PUBLIC_RAZORPAY_KEY_ID',
    ],
    reason: 'PAYMENT_PROVIDER=razorpay',
  },
];

function describeIssue(issue: { message: string; path?: readonly unknown[] | undefined }): string {
  const key = (issue.path ?? [])
    .map((segment) =>
      typeof segment === 'object' && segment !== null && 'key' in segment
        ? String((segment as { key: unknown }).key)
        : String(segment),
    )
    .join('.');
  return `  - ${key || '(root)'}: ${issue.message}`;
}

/** Thrown at startup; the message names every bad variable and where to fix it. */
export class InvalidEnvironmentError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(
      [
        'Invalid environment variables for apps/web:',
        ...problems,
        'Copy apps/web/.env.example to apps/web/.env.local and fill in the values (local Supabase keys come from `pnpm db:start`).',
      ].join('\n'),
    );
    this.name = 'InvalidEnvironmentError';
  }
}

export interface CreateAppEnvOptions {
  /** Defaults to "running on the server"; tests pass it explicitly. */
  readonly isServer?: boolean;
}

/** Validates a variable source. `src/env.ts` calls this once with `process.env`. */
export function createAppEnv(source: EnvSource, options: CreateAppEnvOptions = {}) {
  return createEnv({
    server: serverSchema,
    client: clientSchema,
    runtimeEnv: { ...source },
    emptyStringAsUndefined: true,
    ...(options.isServer === undefined ? {} : { isServer: options.isServer }),
    createFinalSchema: (shape, isServer) =>
      z.object(shape).superRefine((env, ctx) => {
        if (!isServer) return;
        const values = env as Record<string, unknown>;
        for (const rule of PROVIDER_RULES) {
          if (!rule.when(values)) continue;
          for (const key of rule.requires) {
            if (values[key] === undefined) {
              ctx.addIssue({
                code: 'custom',
                path: [key],
                message: `required when ${rule.reason}`,
              });
            }
          }
        }
      }),
    onValidationError: (issues) => {
      throw new InvalidEnvironmentError(issues.map(describeIssue));
    },
  });
}

export type AppEnv = ReturnType<typeof createAppEnv>;
