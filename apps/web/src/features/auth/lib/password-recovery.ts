import { mapAuthError } from '@pravah/identity-access';
import { err, ok, type AsyncResult } from '@pravah/kernel';

/**
 * Password recovery: e-mail a reset link, then set the new password on the recovery session the
 * link opens. identity-access's `AuthGateway` covers every other method but not this one, so the
 * auth surface owns this small port; the Supabase adapter below maps errors with identity-access's
 * `mapAuthError`, so the UI sees the same stable codes (`IDENTITY_RATE_LIMITED`, ...).
 */
export interface PasswordRecovery {
  /** Unknown addresses succeed too: the screen never reveals whether an account exists. */
  sendResetLink(input: { readonly email: string; readonly redirectTo: string }): AsyncResult<void>;
  /** Needs the signed-in (recovery) session of the request. */
  updatePassword(password: string): AsyncResult<void>;
}

interface AuthErrorLike {
  readonly message: string;
  readonly code?: string | undefined;
  readonly status?: number | undefined;
}

/** The two `supabase.auth` methods the adapter uses, structurally (a real client fits). */
export interface RecoveryAuthClient {
  resetPasswordForEmail(
    email: string,
    options?: { redirectTo?: string },
  ): Promise<{ readonly error: AuthErrorLike | null }>;
  updateUser(attributes: { password?: string }): Promise<{ readonly error: AuthErrorLike | null }>;
}

export class SupabasePasswordRecovery implements PasswordRecovery {
  constructor(private readonly auth: RecoveryAuthClient) {}

  async sendResetLink(input: {
    readonly email: string;
    readonly redirectTo: string;
  }): AsyncResult<void> {
    const { error } = await this.auth.resetPasswordForEmail(input.email, {
      redirectTo: input.redirectTo,
    });
    if (!error) return ok();
    const mapped = mapAuthError(error);
    // GoTrue answers some unknown addresses with "user not found"; never let that leak.
    return mapped.code === 'IDENTITY_INVALID_CREDENTIALS' ? ok() : err(mapped);
  }

  async updatePassword(password: string): AsyncResult<void> {
    const { error } = await this.auth.updateUser({ password });
    return error ? err(mapAuthError(error)) : ok();
  }
}
