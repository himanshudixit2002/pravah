import { parseEnv, type EnvSource } from './env';

const VALID: EnvSource = {
  EXPO_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
  EXPO_PUBLIC_SUPABASE_ANON_KEY: 'anon',
  EXPO_PUBLIC_APP_URL: 'http://localhost:3000',
  EXPO_PUBLIC_RAZORPAY_KEY_ID: '',
  EXPO_PUBLIC_SENTRY_DSN: '  ',
  EXPO_PUBLIC_EAS_PROJECT_ID: undefined,
};

describe('parseEnv', () => {
  it('accepts the local defaults and treats blank optional values as unset', () => {
    const env = parseEnv(VALID);

    expect(env.EXPO_PUBLIC_SUPABASE_URL).toBe('http://127.0.0.1:54321');
    expect(env.EXPO_PUBLIC_RAZORPAY_KEY_ID).toBeUndefined();
    expect(env.EXPO_PUBLIC_SENTRY_DSN).toBeUndefined();
    expect(env.EXPO_PUBLIC_EAS_PROJECT_ID).toBeUndefined();
  });

  it('keeps configured optional values', () => {
    const env = parseEnv({
      ...VALID,
      EXPO_PUBLIC_EAS_PROJECT_ID: '0b4e1f5c-2a3d-4e6f-8a9b-1c2d3e4f5a6b',
      EXPO_PUBLIC_RAZORPAY_KEY_ID: 'rzp_test_123',
    });

    expect(env.EXPO_PUBLIC_EAS_PROJECT_ID).toBe('0b4e1f5c-2a3d-4e6f-8a9b-1c2d3e4f5a6b');
    expect(env.EXPO_PUBLIC_RAZORPAY_KEY_ID).toBe('rzp_test_123');
  });

  it('fails fast naming every invalid variable', () => {
    expect(() =>
      parseEnv({
        ...VALID,
        EXPO_PUBLIC_SUPABASE_URL: 'not-a-url',
        EXPO_PUBLIC_SUPABASE_ANON_KEY: undefined,
        EXPO_PUBLIC_EAS_PROJECT_ID: 'abc',
      }),
    ).toThrow(
      /EXPO_PUBLIC_SUPABASE_URL.*EXPO_PUBLIC_SUPABASE_ANON_KEY.*EXPO_PUBLIC_EAS_PROJECT_ID/,
    );
  });
});
