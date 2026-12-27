import { z } from 'zod';

/** Which sign-in methods the auth server has switched on right now. */
export interface AuthProviders {
  readonly email: boolean;
  /** SMS OTP needs an SMS provider (or the local test numbers with one configured). */
  readonly phone: boolean;
  readonly google: boolean;
  readonly signUp: boolean;
}

/** When the settings cannot be read: e-mail stays usable, optional providers are shown as off. */
export const FALLBACK_AUTH_PROVIDERS: AuthProviders = {
  email: true,
  phone: false,
  google: false,
  signUp: true,
};

/** The public `GET /auth/v1/settings` answer of Supabase Auth (only the fields we read). */
const AuthSettingsSchema = z.object({
  external: z.record(z.string(), z.boolean()),
  disable_signup: z.boolean().optional(),
});

/**
 * Reads the provider switches. The Google button is enabled only when the auth server has Google
 * configured (its `GOOGLE_*` credentials), which is the one place that knows for sure.
 */
export function toAuthProviders(json: unknown): AuthProviders {
  const parsed = AuthSettingsSchema.safeParse(json);
  if (!parsed.success) return FALLBACK_AUTH_PROVIDERS;
  const { external, disable_signup: disableSignup } = parsed.data;
  return {
    email: external.email ?? true,
    phone: external.phone ?? false,
    google: external.google ?? false,
    signUp: disableSignup !== true,
  };
}
