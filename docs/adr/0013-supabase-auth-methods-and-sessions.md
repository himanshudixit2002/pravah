# ADR-0013: Supabase Auth for every sign-in method; SSR cookies on web, SecureStore on mobile

Status: Accepted · Date: 2026-10-21

## Decision

- Email + password, magic link, phone OTP and Google all use Supabase Auth. Locally, Mailpit captures emails and `auth.sms.test_otp` provides fixed OTPs for the seeded phone numbers; real providers are environment variables.
- Web uses `@supabase/ssr` with cookie-based sessions refreshed in `proxy.ts`; Server Components read the session, Server Actions act with the user's JWT (RLS applies).
- Mobile stores the session with `expo-secure-store` through a custom storage adapter; tokens never touch AsyncStorage.
- Two-factor uses Supabase MFA (TOTP). Owners and admins are nudged to enrol; the dashboard shows active sessions from `identity-access` session records (refresh-token family metadata) and sends new-login alerts.

## Consequences

- No custom password handling anywhere in the codebase.
