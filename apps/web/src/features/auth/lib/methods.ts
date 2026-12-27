/** The sign-in and sign-up methods offered as tabs (Google sits below them). */
export const AUTH_METHODS = ['password', 'emailLink', 'phone'] as const;
export type AuthMethod = (typeof AUTH_METHODS)[number];

export function isAuthMethod(value: unknown): value is AuthMethod {
  return typeof value === 'string' && (AUTH_METHODS as readonly string[]).includes(value);
}
