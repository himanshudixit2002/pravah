import { CommonErrors, err, ok, type DomainError, type Result } from '@pravah/kernel';
import { z } from 'zod';
import { DEFAULT_PAYMENTS_CONFIG, type PaymentsConfig } from '../../application/deps';
import { THEME_COLOR_PATTERN } from '../../domain/checkout';
import { GATEWAY_PROVIDERS, type GatewayProvider } from '../../domain/constants';
import { type GatewayKeys } from '../../domain/ports';

const optionalSecret = z
  .string()
  .trim()
  .transform((v) => (v === '' ? undefined : v))
  .optional();

/**
 * Every environment variable the payments module reads, validated once at startup. Secrets are
 * server-only: nothing here may be prefixed `NEXT_PUBLIC_` or `EXPO_PUBLIC_`.
 */
export const paymentsEnvSchema = z.object({
  PAYMENTS_PROVIDER: z.enum(GATEWAY_PROVIDERS).optional(),
  RAZORPAY_KEY_ID: optionalSecret,
  RAZORPAY_KEY_SECRET: optionalSecret,
  RAZORPAY_WEBHOOK_SECRET: optionalSecret,
  PAYMENTS_MOCK_WEBHOOK_SECRET: z.string().min(16).default('pravah-mock-webhook-secret'),
  PAYMENTS_SIMULATION: z.enum(['true', 'false']).optional(),
  PAYMENTS_CHECKOUT_NAME: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .default(DEFAULT_PAYMENTS_CONFIG.checkoutName),
  PAYMENTS_THEME_COLOR: z
    .string()
    .regex(THEME_COLOR_PATTERN)
    .default(DEFAULT_PAYMENTS_CONFIG.themeColor),
  PAYMENTS_PLATFORM_FEE_BP: z.coerce.number().int().min(0).max(10_000).default(0),
  PAYMENTS_LINK_EXPIRY_DAYS: z.coerce.number().int().min(1).max(180).default(30),
});
export type PaymentsEnv = z.infer<typeof paymentsEnvSchema>;

export interface PaymentsRuntimeConfig {
  readonly provider: GatewayProvider;
  /** Platform account keys; for the mock, its public key id and webhook secret. Null for Stripe. */
  readonly credentials: GatewayKeys | null;
  readonly settings: PaymentsConfig;
}

export const MOCK_PUBLIC_KEY_ID = 'rzp_test_mock';

/**
 * Picks the provider: an explicit `PAYMENTS_PROVIDER`, else Razorpay when all three keys are set,
 * else the mock (local development needs no keys). An explicit `razorpay` without its keys is a
 * startup error rather than a silent fallback: production must never collect through the mock.
 */
export function resolvePaymentsConfig(
  env: Readonly<Record<string, string | undefined>>,
): Result<PaymentsRuntimeConfig, DomainError> {
  const parsed = paymentsEnvSchema.safeParse(env);
  if (!parsed.success) {
    return err(
      CommonErrors.ValidationFailed({
        issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      }),
    );
  }
  const e = parsed.data;
  const razorpayKeys =
    e.RAZORPAY_KEY_ID && e.RAZORPAY_KEY_SECRET && e.RAZORPAY_WEBHOOK_SECRET
      ? {
          keyId: e.RAZORPAY_KEY_ID,
          keySecret: e.RAZORPAY_KEY_SECRET,
          webhookSecret: e.RAZORPAY_WEBHOOK_SECRET,
        }
      : null;
  const provider = e.PAYMENTS_PROVIDER ?? (razorpayKeys === null ? 'mock' : 'razorpay');
  if (provider === 'razorpay' && razorpayKeys === null) {
    return err(
      CommonErrors.ValidationFailed({
        issues: [
          'RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET are required for razorpay',
        ],
      }),
    );
  }
  const credentials =
    provider === 'razorpay'
      ? razorpayKeys
      : provider === 'mock'
        ? {
            keyId: MOCK_PUBLIC_KEY_ID,
            keySecret: '',
            webhookSecret: e.PAYMENTS_MOCK_WEBHOOK_SECRET,
          }
        : null;
  return ok({
    provider,
    credentials,
    settings: {
      checkoutName: e.PAYMENTS_CHECKOUT_NAME,
      themeColor: e.PAYMENTS_THEME_COLOR,
      platformFeeBasisPoints: BigInt(e.PAYMENTS_PLATFORM_FEE_BP),
      // The mock never moves money, so simulating its checkout is on unless switched off.
      simulationEnabled: provider === 'mock' && e.PAYMENTS_SIMULATION !== 'false',
      defaultLinkExpiryDays: e.PAYMENTS_LINK_EXPIRY_DAYS,
      timezoneOffsetMinutes: DEFAULT_PAYMENTS_CONFIG.timezoneOffsetMinutes,
    },
  });
}
