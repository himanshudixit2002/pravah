import { describe, expect, it, vi } from 'vitest';
import { SupabasePasswordRecovery, type RecoveryAuthClient } from './password-recovery';

function client(overrides: Partial<RecoveryAuthClient> = {}): RecoveryAuthClient {
  return {
    resetPasswordForEmail: vi.fn(async () => ({ error: null })),
    updateUser: vi.fn(async () => ({ error: null })),
    ...overrides,
  };
}

describe('SupabasePasswordRecovery', () => {
  it('asks Supabase for a reset link that returns to the given URL', async () => {
    const auth = client();
    const recovery = new SupabasePasswordRecovery(auth);
    const result = await recovery.sendResetLink({
      email: 'asha@example.com',
      redirectTo: 'http://localhost:3000/auth/callback?next=%2Freset-password',
    });
    expect(result.ok).toBe(true);
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('asha@example.com', {
      redirectTo: 'http://localhost:3000/auth/callback?next=%2Freset-password',
    });
  });

  it('never reveals that an address has no account', async () => {
    const recovery = new SupabasePasswordRecovery(
      client({
        resetPasswordForEmail: async () => ({
          error: { message: 'User not found', code: 'user_not_found', status: 404 },
        }),
      }),
    );
    expect(
      (await recovery.sendResetLink({ email: 'x@example.com', redirectTo: 'http://a.b' })).ok,
    ).toBe(true);
  });

  it('surfaces rate limits with the identity error code', async () => {
    const recovery = new SupabasePasswordRecovery(
      client({
        resetPasswordForEmail: async () => ({
          error: { message: 'too many', code: 'over_email_send_rate_limit', status: 429 },
        }),
      }),
    );
    const result = await recovery.sendResetLink({
      email: 'x@example.com',
      redirectTo: 'http://a.b',
    });
    expect(result.ok ? null : result.error.code).toBe('IDENTITY_RATE_LIMITED');
  });

  it('sets the new password and maps a weak one to a validation failure', async () => {
    const auth = client();
    expect((await new SupabasePasswordRecovery(auth).updatePassword('n3w-Passw0rd')).ok).toBe(true);
    expect(auth.updateUser).toHaveBeenCalledWith({ password: 'n3w-Passw0rd' });

    const weak = new SupabasePasswordRecovery(
      client({
        updateUser: async () => ({
          error: { message: 'Password is too weak', code: 'weak_password', status: 422 },
        }),
      }),
    );
    const result = await weak.updatePassword('12345678');
    expect(result.ok ? null : result.error.code).toBe('VALIDATION_FAILED');
  });
});
