# identity-access brief

Wave 1 · `@pravah/identity-access` · migration `20261021010100_identity-access.sql` · pgTAP `supabase/tests/identity-access.sql` · LLD `docs/modules/identity-access.md` · ADR range 0050-0052

## Scope (SPEC: Authentication and security; Customer account profile/privacy; Observability)

Users, sign-in methods, sessions and devices, two-factor, new-login alerts, user profile and preferences, privacy controls (export my data, delete my account), platform-admin flag lookup. Supabase Auth does the credential work (ADR-0013); this module owns everything around it.

## Depends on

Foundation only. Consumed by: organizations (membership lookups by user), notifications (user preferences), customers (linking a user to customer records), platform-admin.

## Public API (minimum)

- Ports: `AuthGateway` (signUpWithPassword, signInWithPassword, sendMagicLink, sendPhoneOtp, verifyOtp, signInWithGoogle (returns redirect URL), signOut, getSession, enrollTotp, verifyTotp, listFactors, unenrollFactor, refreshSession). Adapters: `SupabaseAuthGateway` (wraps `supabase.auth.*`) and `MockAuthGateway` (in-memory users, fixed OTP `123456`). Contract suite for `AuthGateway`.
- Ports: `UserProfileRepository`, `SessionRegistry` (records devices/sessions with label, platform, ip, lastSeenAt; revoke), `UserPreferencesRepository`.
- Use cases: `RegisterUser` (after Supabase sign-up: create profile row, emit `UserRegistered`), `RecordLogin` (upsert session/device, detect new device → emit `NewLoginDetected`), `ListSessions`, `RevokeSession`, `UpdateProfile`, `UpdatePreferences` (locale en-IN/hi-IN, timezone, theme), `RequestDataExport` (creates an export job row; the job itself is implemented by platform tooling: `TODO(later-data-export-job)` is NOT acceptable here: implement a `DataExportJob` row + a `buildUserExport` query that gathers the user's own rows from tables this module owns, and expose a port `UserDataExporter` other modules can register contributors to), `RequestAccountDeletion` (soft: schedules deletion with 30-day grace; `CancelAccountDeletion`), `IsPlatformAdmin` query.
- `buildActorContext(session, membership)` helper that produces a kernel `ActorContext` from a Supabase session + an organization membership (role permissions, branchIds, isPlatformAdmin).
- Contracts: `SignInWithPasswordInput`, `PhoneOtpInput`, `VerifyOtpInput`, `ProfileDto`, `PreferencesDto`, `SessionDto`.

## Tables

- `user_profiles` (id = auth.users id, display_name, avatar_file_id, locale, timezone, theme, phone_verified_at, email_verified_at, marketing_consent, consent_log jsonb, deletion_requested_at, deleted_at, version, audit columns).
- `user_sessions` (id, user_id, supabase_session_id text, device_label, platform ('web'|'android'|'ios'), user_agent, ip_address inet, last_seen_at, revoked_at, created_at).
- `user_preferences` is part of `user_profiles` (jsonb `preferences`) to keep one row per user; document the shape with Zod.
- `data_export_jobs` (id, user_id, status ('queued'|'running'|'done'|'failed'), file_id, requested_at, completed_at, error).
- Trigger: `on auth.users insert` → create `user_profiles` row (`handle_new_user`, security definer). Guard with `if not exists` so the stub auth schema works.

## RLS

Users read/update only their own rows; platform admins read all. `user_sessions`: owner select/update(revoke); inserts by service role (the login hook) and by the user themselves.

## SQL functions

- `identity_record_login(p_supabase_session_id, p_device_label, p_platform, p_user_agent, p_ip)` returns jsonb {sessionId, isNewDevice}; appends `NewLoginDetected` when the device label is unseen in 30 days.
- `identity_request_deletion()` / `identity_cancel_deletion()`.

## Events

Publishes: `UserRegistered`, `NewLoginDetected`. Consumes: none.

## Tests

Use case tests with `MockAuthGateway`; contract suite for `AuthGateway` run against the mock (the Supabase adapter's argument mapping is unit-tested with a fake client object). pgTAP: isolation for every table (user A cannot see user B's profile/sessions), trigger creates profile, record_login new-device detection.

## Notes

- Never store passwords, OTPs or tokens in your tables.
- Expose a `requireVerifiedContact(profile)` domain rule used by customers linking.
- Mobile stores the Supabase session in SecureStore: provide `SessionStorageAdapter` port with `InMemorySessionStorage`; the apps implement cookie/SecureStore adapters.
