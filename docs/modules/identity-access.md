# identity-access

Wave 1 · `@pravah/identity-access` · migration `20261021010100_identity-access.sql` · pgTAP `supabase/tests/identity-access.sql` · ADRs 0050, 0051

## Responsibilities

Supabase Auth does the credential work (ADR-0013). This module owns everything around it:

- Sign-in flows as use cases over an `AuthGateway` port: email/phone + password, magic link, phone OTP, Google (redirect URL), sign-out, session read/refresh, TOTP enrolment/verification/listing/removal.
- The user profile (`user_profiles`): display name, avatar, denormalised contact columns with verification timestamps, preferences (locale `en-IN`/`hi-IN`, timezone, theme, reduced motion), marketing consent with an append-only consent log.
- Sessions and devices (`user_sessions`): one row per Supabase session, device label, platform, IP, last seen, revocation, and new-login detection that publishes `NewLoginDetected`.
- Privacy controls: "export my data" (`data_export_jobs` + a `UserDataExporter` registry other modules contribute to) and "delete my account" (soft, 30-day grace, worker finalisation).
- Platform-admin flag lookup and `buildActorContext(session, membership)` for composition roots.

Not here: organizations/memberships (organizations module), notification preferences (notifications module), customer linking itself (customers module; it calls `requireVerifiedContact`).

## Entities and invariants

| Entity | Key invariants |
| --- | --- |
| `UserProfile` (aggregate, `id` = auth user id) | Display name 1–80 chars, whitespace collapsed. `email`/`phone`/`*_verified_at` mirror `auth.users` and are never client-writable (column guard trigger). Consent changes always append to `consentLog`. `registeredAt` is set once; `markRegistered` is idempotent. Lifecycle `active → deletion_scheduled → active|deleted`; finalisation only after `DELETION_GRACE_DAYS` (30) and it anonymises name, avatar and contact columns. Deleted profiles refuse every edit (`IDENTITY_ACCOUNT_DELETED`). |
| `UserPreferences` (value object) | Locale from the closed `LOCALES` list, IANA timezone validated with `Intl.DateTimeFormat`, theme from `THEMES`, `reducedMotion` boolean. Defaults: `en-IN`, `Asia/Kolkata`, `system`, `false`. |
| `UserSession` (entity) | Never stores tokens. `(userId, supabaseSessionId)` unique. Labels cleaned and capped at 120 chars, user agents at 512. `active → revoked` only; revoking twice is `INVALID_STATE_TRANSITION`. `touch` is a no-op on a revoked session. |
| New-device rule (`detectNewDevice`) | Re-recording a known session is a touch, never new. Any row (active or revoked) with the same normalised label seen in the last `NEW_DEVICE_WINDOW_DAYS` (30) makes the device familiar. The first login of an account is new. Mirrored exactly in `identity_record_login`. |
| `DataExportJob` (entity) | `queued → running → done|failed`, `queued → failed`. At most one pending (`queued`/`running`) job per user, enforced by a unique partial index. `done` requires `fileId`. |
| `requireVerifiedContact(profile)` | Returns only the verified email/phone; fails with `IDENTITY_CONTACT_NOT_VERIFIED` when neither is verified and `IDENTITY_ACCOUNT_DELETED` for deleted profiles. The customers module must call it before linking. |

Errors are defined in `src/domain/errors.ts` (`IDENTITY_*`) on top of `CommonErrors`.

## Ports (`src/domain/ports.ts`)

| Port | Purpose | Adapters |
| --- | --- | --- |
| `AuthGateway` | signUpWithPassword, signInWithPassword, sendMagicLink, sendPhoneOtp, verifyOtp, signInWithGoogle (returns URL), signOut(scope), getSession, refreshSession, enrollTotp, verifyTotp (challenge+verify), listFactors, unenrollFactor | `SupabaseAuthGateway` (wraps `supabase.auth.*`, optional server-side session verification), `MockAuthGateway` (in-memory users, fixed OTP `123456`, `completeGoogleSignIn` helper); contract suite `authGatewayContract` |
| `AuthAdminGateway` | `deleteUser` (soft delete at the provider; worker only) | `SupabaseAuthAdminGateway` (`auth.admin.deleteUser(id, true)`), `MockAuthAdminGateway` |
| `UserProfileRepository` | findById, register (idempotent, appends `UserRegistered` once), save (optimistic `version`), scheduleDeletion, cancelDeletion, listDueForDeletion, finalizeDeletion | `SupabaseUserProfileRepository` (RLS reads, `identity_*` RPCs for lifecycle), `InMemoryUserProfileRepository`; contract suite `userProfileRepositoryContract` |
| `UserPreferencesRepository` | getPreferences (defaults when unset), savePreferences | same classes as above (preferences are columns of `user_profiles`) |
| `SessionRegistry` | recordLogin (appends `NewLoginDetected` atomically), findById, findBySupabaseSessionId, listForUser, revoke, revokeOthers | `SupabaseSessionRegistry`, `InMemorySessionRegistry`; contract suite `sessionRegistryContract` |
| `SessionStorageAdapter` | getItem/setItem/removeItem, the shape supabase-js accepts as `auth.storage` | `InMemorySessionStorage`; apps provide cookie (web) and SecureStore (mobile) adapters |
| `DataExportJobRepository` | findById, findPendingForUser, listForUser, request (dedupes), update (worker), listQueued (worker) | `SupabaseDataExportJobRepository`, `InMemoryDataExportJobRepository` |
| `UserDataExporter` / `UserDataContributor` | registry of per-module contributors; `build(userId)` gathers every section or fails as a whole | `CompositeUserDataExporter` + `createIdentityAccessContributor` (this module's section) |
| `ExportFileStore` | store the finished JSON archive, returns a `FileId` | `InMemoryExportFileStore`; the files module provides the private-bucket adapter |
| `PlatformAdminLookup` | isPlatformAdmin(userId) | `SupabasePlatformAdminLookup` (`platform_admins` under RLS), `InMemoryPlatformAdminLookup` |

Supabase adapters accept the real `SupabaseClient` or any `SupabaseClientLike` (structural type in `infrastructure/supabase/client.ts`), so their mapping is unit-tested with `FakeSupabaseClient`.

## Use cases and queries (`src/application/`)

All take `(input, ctx: ActorContext)` and return `AsyncResult<Dto>`; inputs are re-validated with the Zod contracts.

| Use case | Actor rule | Notes |
| --- | --- | --- |
| `auth.*`: `SignUpWithPassword`, `SignInWithPassword`, `SendMagicLink`, `SendPhoneOtp`, `VerifyOtp`, `StartGoogleSignIn`, `GetCurrentSession`, `RefreshSession` | anonymous | Thin wrappers over `AuthGateway`; `confirmationRequired` is reported when sign-up returns no session |
| `auth.SignOut` | anonymous allowed | Signs out at the provider, then marks registry rows revoked (`local`: this device, `others`: all but this, `global`: all); registry failures are logged, not surfaced |
| `auth.EnrollTotp`, `VerifyTotp`, `ListMfaFactors`, `UnenrollMfaFactor` | `requireActor` | Secrets go straight to the screen, never logged or stored |
| `RegisterUser` | `requireActor` | Completes the trigger-created profile, sets preferences and method, emits `UserRegistered` once; later calls return the profile with `created: false` |
| `RecordLogin` | `requireActor` | Upserts the device row; `isNewDevice` comes from the registry which appended `NewLoginDetected` |
| `ListSessions`, `RevokeSession`, `RevokeOtherSessions` | `requireActor` | Another user's session reads as `IDENTITY_SESSION_NOT_FOUND`; revoke-others calls `signOut('others')` at the provider first |
| `GetProfile`, `IsPlatformAdmin`, `BuildUserExport` | self, or any user for a platform admin (`requireSelfOrPlatformAdmin`) | |
| `UpdateProfile` | `requireActor` | `expectedVersion` → `CONFLICT` on mismatch; consent changes recorded with source `profile_settings` |
| `GetPreferences`, `UpdatePreferences` | `requireActor` | Partial patch merged over current values |
| `RequestDataExport`, `GetDataExportJob`, `ListDataExportJobs` | `requireActor` | Pending job is returned instead of a duplicate; others' jobs read as not found (admins may read) |
| `ProcessDataExportJob` | `requireServiceRole` | queued → running → done (archive stored) or failed (reason on the row); a failed job is a successful run |
| `RequestAccountDeletion`, `CancelAccountDeletion` | `requireActor` | Domain transition validated first, then persisted through the SQL function which re-checks |
| `FinalizeAccountDeletions` | `requireServiceRole` | Scheduled job: anonymise due profiles, revoke sessions, soft-delete the auth user; per-user failures are reported, never stop the batch |

Helpers: `buildActorContext(session, membership, { clock, logger, isPlatformAdmin, correlationId })` (no session → anonymous; inactive membership → signed in but no organization/permissions; `'*'` in the role → wildcard), `requireSelfOrPlatformAdmin`, `requireServiceRole`, `createIdentityAccessModule(deps)`, `createInMemoryIdentityAccess(options)`.

## State machines

```mermaid
stateDiagram-v2
  [*] --> active
  active --> deletion_scheduled: request_deletion
  deletion_scheduled --> active: cancel_deletion
  deletion_scheduled --> deleted: finalize_deletion (after 30 days, worker)
  deleted --> [*]
```

```mermaid
stateDiagram-v2
  [*] --> active: identity_record_login
  active --> active: touch (same session)
  active --> revoked: revoke / revokeOthers / sign-out / finalize deletion
  revoked --> [*]
```

```mermaid
stateDiagram-v2
  [*] --> queued: RequestDataExport
  queued --> running: worker start
  queued --> failed: worker fail
  running --> done: archive stored (file_id)
  running --> failed: contributor or store failed
```

## Main flow: sign-in with new-login alert

```mermaid
sequenceDiagram
  participant App as Web / Mobile
  participant SA as Server Action / RPC
  participant AG as AuthGateway (Supabase)
  participant UC as RecordLoginUseCase
  participant DB as identity_record_login (Postgres)
  participant Q as outbox / pgmq
  participant NOT as notifications handler
  App->>SA: signIn(credentials)
  SA->>AG: signInWithPassword
  AG-->>SA: AuthSession (sessionId from JWT claim)
  SA->>UC: execute({ supabaseSessionId, deviceLabel, platform, userAgent, ipAddress }, ctx)
  UC->>DB: rpc identity_record_login
  DB->>DB: upsert user_sessions; label unseen in 30 days?
  DB->>Q: app.append_event(NewLoginDetected) (same transaction)
  DB-->>UC: { sessionId, isNewDevice, session }
  UC-->>App: RecordLoginOutput
  Q->>NOT: NewLoginDetected → login.new_device push / inbox
```

`RegisterUser` runs once per account right after the first session (`identity_register_user` → `UserRegistered`). On every later sign-in the apps call `RecordLogin` only; calling `RegisterUser` again is harmless.

## Tables and RLS

| Table | Purpose | RLS |
| --- | --- | --- |
| `user_profiles` (id = auth user id, display_name, avatar_file_id, email citext, phone, email_verified_at, phone_verified_at, locale, timezone, theme, preferences jsonb, marketing_consent, consent_log jsonb, registered_at, registration_method, deletion_requested_at, deleted_at, version, audit) | Profile + preferences + lifecycle | select: own or platform admin; update: own, with the column guard trigger `user_profiles_protect_columns` rejecting contact, registration and lifecycle columns (`42501`); no insert/delete policies |
| `user_sessions` (id, user_id, supabase_session_id, device_label, platform, user_agent, ip_address inet, last_seen_at, revoked_at, audit; unique (user_id, supabase_session_id)) | Devices and sessions | select: own or platform admin; insert: own; update: own; service role bypasses (login hooks, workers) |
| `data_export_jobs` (id, user_id, status, file_id, requested_at, started_at, completed_at, error, audit; unique pending per user) | Export requests | select: own or platform admin; insert: own and `queued`; update: service role only |

Triggers: `on_auth_user_created` → `handle_new_user` (profile row with a provisional name), `on_auth_user_updated` → `handle_user_updated` (contact and verification sync); both guarded with `if exists auth.users` so the stub auth schema works, both read `to_jsonb(new)` so the missing `*_confirmed_at` columns of the stub are tolerated.

SQL functions (`security definer`, `set search_path = public`, errors raised as `'CODE: message'` and mapped by `mapPostgrestError`):

| Function | Grant | Behaviour |
| --- | --- | --- |
| `identity_register_user(p_display_name, p_method, p_locale, p_timezone, p_email, p_phone)` → `{ profile, created }` | authenticated | Idempotent completion of the profile; auth.users contact wins over the arguments; `UserRegistered` appended once (advisory lock per user) |
| `identity_record_login(p_supabase_session_id, p_device_label, p_platform, p_user_agent, p_ip)` → `{ sessionId, isNewDevice, session }` | authenticated | Upsert/touch; new-device rule; `NewLoginDetected`; revoked session returned untouched; malformed IP dropped |
| `identity_revoke_session(p_session_id)` → session | authenticated | Owner only; twice → `INVALID_STATE_TRANSITION` |
| `identity_revoke_other_sessions(p_keep_supabase_session_id)` → count | authenticated | |
| `identity_request_deletion(p_source)` / `identity_cancel_deletion(p_source)` → profile | authenticated | State re-checked; consent log appended |
| `identity_request_data_export()` → job | authenticated | Returns the pending job; unique index backs the race |
| `identity_due_deletions(p_before, p_limit)` → rows, `identity_finalize_deletion(p_user_id)` → profile | service_role | Grace period enforced; anonymises and revokes sessions atomically |

No new permission keys: every operation is scoped to the acting user or the platform admin flag.

### Grants

Supabase's default privileges grant `EXECUTE` on every new public function, and every privilege on every new table, to `anon`, `authenticated` and `service_role` directly (not through `PUBLIC`). The migration therefore revokes every function and table by name from all of them and grants back exactly its callers; the pgTAP grant matrix lists every identity function (an unlisted one fails) and checks the table privileges.

| Object | anon | authenticated | service_role |
| --- | --- | --- | --- |
| user functions (`identity_register_user`, `identity_record_login`, `identity_revoke_session`, `identity_revoke_other_sessions`, `identity_request_deletion`, `identity_cancel_deletion`, `identity_request_data_export`) | no | execute | no (they act on `auth.uid()` only) |
| `identity_due_deletions`, `identity_finalize_deletion` | no | no | execute (deletion sweeper) |
| `handle_new_user`, `handle_user_updated`, `app.identity_protect_profile_columns` | no | no | no (trigger functions need no grant) |
| `app.identity_require_user`, `app.identity_iso` | no | no | no (called inside the definer functions only) |
| `user_profiles` | none | select, update | all (bypasses RLS) |
| `user_sessions` | none | select, insert, update | all |
| `data_export_jobs` | none | select, insert | all (the worker moves jobs along) |

## Events

Publishes `UserRegistered` (from `identity_register_user` / the in-memory profile repository) and `NewLoginDetected` (from `identity_record_login` / the in-memory session registry). The write adapter owns the append so the event and the row change are one transaction (ADR-0051); use cases never publish these themselves. Consumes none.

## Extension points

- `UserDataExporter.register(contributor)`: every module adds its own section (`{ key: '<module>', collect(userId) }`) in the composition root; a failing contributor fails the export so an archive is never silently partial.
- `ExportFileStore`: the files module provides the production adapter (private bucket, signed download URL); `data_export_jobs.file_id` points at its row.
- `SessionStorageAdapter`: apps implement cookie (web, `@supabase/ssr`) and SecureStore (mobile) storage; `InMemorySessionStorage` for tests and demos.
- `AuthGateway`: swapping the identity provider means one new adapter plus running `authGatewayContract`.
- `MembershipSnapshot`: the organizations module's `resolveMembership` output feeds `buildActorContext`.
- Session enforcement: `RevokeSession` marks the registry row; the apps' session refresh consults `findBySupabaseSessionId` and signs the device out when it is revoked. `RevokeOtherSessions` also revokes refresh tokens at the provider.

## Testing

Vitest: domain (profile lifecycle, session transitions, new-device rule with fast-check properties, export job, preferences), every use case on the in-memory module, contract suites for `AuthGateway`, `SessionRegistry` and `UserProfileRepository` against the in-memory adapters, Supabase adapters against `FakeSupabaseClient` and a scripted auth client (argument and error mapping), a runtime check that a real supabase-js client exposes the query chain used. pgTAP: isolation for all three tables, triggers, every function's happy path, authentication and state failures, worker-only grants, the unique pending-export index.

## Open items

None tagged `TODO(later-*)`: every "designed now, built later" concern of this module (production export file storage, cookie/SecureStore session storage, membership resolution) is a port implemented by the module that owns it.
